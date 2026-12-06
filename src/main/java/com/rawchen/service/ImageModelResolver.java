package com.rawchen.service;

import com.rawchen.dto.ImageModelCatalogItem;
import com.rawchen.dto.ImageModelOption;
import com.rawchen.entity.ModelPrice;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 图像模型解析器（数据驱动，不再硬编码模型名）
 * <p>
 * <b>数据约定</b>（全部来自 model_price 表，前台下拉与后台配置实时同步）：
 * <ul>
 *   <li>model_code 表示一个「价格点」：<code>&lt;基础模型&gt;</code> / <code>&lt;基础模型&gt;-2k</code> /
 *       <code>&lt;基础模型&gt;-4k</code>，后缀即分辨率档位；</li>
 *   <li>provider 决定模型家族：OpenAI → gpt（GPT），Google → nano（Nano）；</li>
 *   <li>前端可切换的模型 = 所有价格点去掉分辨率后缀后的「基础模型」。</li>
 * </ul>
 *
 * <b>上游模型与密钥规则</b>（保持既有行为不变）：
 * <ul>
 *   <li>GPT 家族：上游模型名不带分辨率后缀（分辨率通过 size 参数表达）；1K 用 api-key，
 *       2K/4K 用 api-key-hr；</li>
 *   <li>Nano 家族：上游模型名带分辨率后缀（<code>&lt;基础模型&gt;-2k/-4k</code>）；始终使用 api-key；
 *       当某个 Nano 模型未单独配置 2K/4K 价格时，回退到共享的 preview 系列价格与上游模型
 *       （与改造前行为完全一致）。</li>
 * </ul>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ImageModelResolver {

    /** 1K 分辨率档位 */
    public static final String RESOLUTION_1K = "1K";

    /** 2K 分辨率档位 */
    public static final String RESOLUTION_2K = "2K";

    /** 4K 分辨率档位 */
    public static final String RESOLUTION_4K = "4K";

    /** GPT（OpenAI）家族标识 */
    public static final String FAMILY_GPT = "gpt";

    /** Nano（Google）家族标识 */
    public static final String FAMILY_NANO = "nano";

    /** 普通密钥通道 */
    public static final String KEY_TYPE_DEFAULT = "api-key";

    /** 高分辨率密钥通道 */
    public static final String KEY_TYPE_HR = "api-key-hr";

    /** 默认模型（未指定模型时使用） */
    public static final String DEFAULT_MODEL = "gpt-image-2";

    /**
     * Nano 家族高分辨率共享的价格/上游模型基础名。
     * 改造前，Nano 模型在 2K/4K 时统一使用 gemini-3.1-flash-image-preview 系列，
     * 这里保留为回退规则，保证行为不变。
     */
    private static final String NANO_HD_FALLBACK_BASE = "gemini-3.1-flash-image-preview";

    /** 全部分辨率档位 */
    private static final List<String> RESOLUTIONS = Arrays.asList(RESOLUTION_1K, RESOLUTION_2K, RESOLUTION_4K);

    /** 分辨率档位对应的标准尺寸（用于把档位还原成上游可识别的 size） */
    private static final Map<String, String> RESOLUTION_SIZE = new LinkedHashMap<>();

    static {
        RESOLUTION_SIZE.put(RESOLUTION_1K, "1024x1024");
        RESOLUTION_SIZE.put(RESOLUTION_2K, "2560x1440");
        RESOLUTION_SIZE.put(RESOLUTION_4K, "3840x2160");
    }

    private final ModelPriceService modelPriceService;

    /**
     * 构建可切换的模型目录（前台下拉数据源）
     *
     * @return 模型目录（仅包含至少有一个已配置价格档位的模型）
     */
    public List<ImageModelCatalogItem> buildCatalog() {
        Map<String, ModelPrice> rowMap = loadRowMap();

        // 收集所有基础模型（保持数据库 sort_order 的顺序）
        LinkedHashMap<String, ModelPrice> baseModels = new LinkedHashMap<>();
        for (ModelPrice row : rowMap.values()) {
            String base = stripResolutionSuffix(row.getModelCode());
            if (base == null || base.isEmpty()) {
                continue;
            }
            // 同名基础模型取排序最靠前的一行作为展示信息来源
            baseModels.putIfAbsent(base, row);
        }

        List<ImageModelCatalogItem> catalog = new ArrayList<>();
        for (String base : baseModels.keySet()) {
            ModelPrice baseRow = baseModels.get(base);
            ImageModelCatalogItem item = new ImageModelCatalogItem();
            item.setModelCode(base);

            String displayName = baseRow != null ? baseRow.getModelName() : base;
            String provider = baseRow != null ? baseRow.getProvider() : null;
            List<ImageModelOption> options = new ArrayList<>();

            for (String resolution : RESOLUTIONS) {
                ImageModelOption option = resolveWith(rowMap, base, RESOLUTION_SIZE.get(resolution));
                if (!Boolean.TRUE.equals(option.getConfigured())) {
                    continue;
                }
                options.add(option);
                if (RESOLUTION_1K.equals(resolution)) {
                    // 1K 档位的名称最贴近模型本身，优先作为展示名
                    displayName = option.getModelName();
                    provider = option.getProvider();
                }
            }

            if (options.isEmpty()) {
                // 所有档位都未配置价格 → 不出现在前台可选列表中
                continue;
            }

            if (displayName == null) {
                displayName = options.get(0).getModelName();
            }
            if (provider == null) {
                provider = options.get(0).getProvider();
            }

            item.setModelName(displayName);
            item.setProvider(provider);
            item.setFamily(options.get(0).getFamily());
            item.setOptions(options);
            catalog.add(item);
        }
        return catalog;
    }

    /**
     * 解析指定模型 + 尺寸对应的价格点、上游模型与密钥通道
     *
     * @param modelParam 前端传入的模型（可以是基础模型，也可以是带分辨率后缀的价格点）
     * @param size       图片尺寸（如 1024x1024 / 2560x1440 / 3840x2160）
     * @return 解析结果
     */
    public ImageModelOption resolve(String modelParam, String size) {
        return resolveWith(loadRowMap(), modelParam, size);
    }

    /**
     * 解析指定模型 + 尺寸对应的价格点、上游模型与密钥通道（使用已加载的价格表）
     *
     * @param rowMap     model_code → 价格配置
     * @param modelParam 前端传入的模型
     * @param size       图片尺寸
     * @return 解析结果
     */
    public ImageModelOption resolveWith(Map<String, ModelPrice> rowMap, String modelParam, String size) {
        String base = stripResolutionSuffix(modelParam);
        if (base == null || base.isEmpty()) {
            base = DEFAULT_MODEL;
        }
        String resolution = detectResolution(size);

        ModelPrice baseRow = rowMap.get(base);
        String family = detectFamily(base, baseRow != null ? baseRow.getProvider() : null);

        // 1）精确命中：<base> / <base>-2k / <base>-4k
        ModelPrice row = rowMap.get(base + resolutionSuffix(resolution));
        // 2）Nano 家族未单独配置高分辨率价格时，回退到共享的 preview 系列
        if (row == null && FAMILY_NANO.equals(family) && !RESOLUTION_1K.equals(resolution)) {
            row = rowMap.get(NANO_HD_FALLBACK_BASE + resolutionSuffix(resolution));
        }

        String priceModelCode = row != null ? row.getModelCode() : base + resolutionSuffix(resolution);
        BigDecimal price = row != null && row.getPrice() != null ? row.getPrice() : BigDecimal.ZERO;

        // 上游实际调用的模型名
        String apiModel;
        if (FAMILY_NANO.equals(family)) {
            String rowBase = stripResolutionSuffix(priceModelCode);
            apiModel = RESOLUTION_1K.equals(resolution) ? rowBase : rowBase + resolutionSuffix(resolution);
        } else {
            // GPT 家族上游模型名不带分辨率后缀
            apiModel = base;
        }

        // 密钥通道：Nano 固定普通 key；GPT 高分辨率走 api-key-hr
        String keyType = FAMILY_NANO.equals(family)
                ? KEY_TYPE_DEFAULT
                : (RESOLUTION_1K.equals(resolution) ? KEY_TYPE_DEFAULT : KEY_TYPE_HR);

        ImageModelOption option = new ImageModelOption();
        option.setModelCode(base);
        option.setModelName(row != null ? row.getModelName() : base);
        option.setProvider(row != null ? row.getProvider() : (baseRow != null ? baseRow.getProvider() : null));
        option.setFamily(family);
        option.setResolution(resolution);
        option.setPrice(price);
        option.setPriceModelCode(priceModelCode);
        option.setApiModel(apiModel);
        option.setKeyType(keyType);
        option.setConfigured(price.compareTo(BigDecimal.ZERO) > 0);
        return option;
    }

    /**
     * 加载所有启用的价格配置：model_code → ModelPrice
     */
    private Map<String, ModelPrice> loadRowMap() {
        List<ModelPrice> rows = modelPriceService.getAllEnabled();
        Map<String, ModelPrice> rowMap = new LinkedHashMap<>();
        for (ModelPrice row : rows) {
            if (row.getModelCode() != null) {
                rowMap.put(row.getModelCode(), row);
            }
        }
        return rowMap;
    }

    /**
     * 判断模型家族：优先按 provider，其次按模型代码前缀
     */
    public static String detectFamily(String modelCode, String provider) {
        if (provider != null) {
            String p = provider.toLowerCase(Locale.ROOT);
            if (p.contains("openai")) {
                return FAMILY_GPT;
            }
            if (p.contains("google")) {
                return FAMILY_NANO;
            }
        }
        if (modelCode != null) {
            String c = modelCode.toLowerCase(Locale.ROOT);
            if (c.startsWith("gemini") || c.startsWith("nano")) {
                return FAMILY_NANO;
            }
        }
        return FAMILY_GPT;
    }

    /**
     * 去掉模型代码中的分辨率后缀，得到基础模型代码
     */
    public static String stripResolutionSuffix(String modelCode) {
        if (modelCode == null) {
            return null;
        }
        String code = modelCode.trim();
        if (code.endsWith("-2k") || code.endsWith("-4k")) {
            return code.substring(0, code.length() - 3);
        }
        return code;
    }

    /**
     * 分辨率档位对应的模型代码后缀
     */
    public static String resolutionSuffix(String resolution) {
        if (RESOLUTION_2K.equals(resolution)) {
            return "-2k";
        }
        if (RESOLUTION_4K.equals(resolution)) {
            return "-4k";
        }
        return "";
    }

    /**
     * 根据图片尺寸推断分辨率档位
     */
    public static String detectResolution(String size) {
        if (size == null || size.isEmpty()) {
            return RESOLUTION_1K;
        }
        String[] parts = size.split("x");
        if (parts.length != 2) {
            return RESOLUTION_1K;
        }
        int width;
        int height;
        try {
            width = Integer.parseInt(parts[0].trim());
            height = Integer.parseInt(parts[1].trim());
        } catch (NumberFormatException e) {
            return RESOLUTION_1K;
        }
        if ((width == 3840 && height == 2160) || (width == 2160 && height == 3840)) {
            return RESOLUTION_4K;
        }
        if ((width == 2560 && height == 1440) || (width == 1440 && height == 2560)) {
            return RESOLUTION_2K;
        }
        // 兜底：任意一边达到 2048 及以上视为高分辨率（按 2K 计费，避免高分辨率档位漏计费）
        if (width >= 2048 || height >= 2048) {
            return RESOLUTION_2K;
        }
        return RESOLUTION_1K;
    }
}
