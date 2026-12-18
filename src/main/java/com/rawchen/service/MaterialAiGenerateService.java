package com.rawchen.service;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.rawchen.config.OssConfig;
import com.rawchen.dto.MaterialAiGenerateDTO;
import com.rawchen.entity.MaterialAsset;
import com.rawchen.entity.MaterialCategory;
import com.rawchen.util.DeepSeekUtil;
import com.rawchen.util.GptUtil;
import com.rawchen.util.ImagePayload;
import com.rawchen.vo.MaterialAiGenerateItemVO;
import com.rawchen.vo.MaterialAiGenerateStatusVO;
import com.rawchen.vo.MaterialCategoryVO;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executor;

/**
 * 素材库 AI 生成服务。
 * <p>
 * 流程：
 * <ol>
 *     <li>上传 1~5 张系列实拍图作为参考图；</li>
 *     <li>按「人物 / 服装 / 姿态」三类分别调用 gpt-image-2 生成一张素材图
 *         （姿态库只取第 1 张参考图，避免浪费服务器资源）；</li>
 *     <li>把生成结果交给 DeepSeek 解析出发型 / 服装 / 姿态等标签，作为素材标题；</li>
 *     <li>生成结果先进入「待确认」状态，<b>不会直接入库</b>；用户确认后调用
 *         {@link #confirm(String, List)} 写入「自定义」小类（已存在则复用）并落库；</li>
 *     <li>若对某一类结果不满意，可调用 {@link #regenerate(String, String)}
 *         只重新生成该类型（复用原批次参考图与模型）。</li>
 * </ol>
 * 生成过程是异步的：接口立即返回批次ID，前端轮询批次状态获取结果。
 *
 * @author RawChen
 */
@Slf4j
@Service
public class MaterialAiGenerateService {

    /**
     * 人物素材库
     */
    public static final String TARGET_PORTRAIT = "portrait";

    /**
     * 服装素材库
     */
    public static final String TARGET_COSTUME = "costume";

    /**
     * 姿态库
     */
    public static final String TARGET_POSE = "pose";

    /**
     * 自定义分类编码
     */
    public static final String CUSTOM_CATEGORY_CODE = "custom";

    /**
     * 自定义分类名称
     */
    public static final String CUSTOM_CATEGORY_NAME = "自定义";

    private static final String DEFAULT_MODEL = "gpt-image-2";

    /**
     * 人物素材库固定尺寸：4:5 → 1024x1280
     */
    private static final String SIZE_PORTRAIT = "1024x1280";

    private static final String RATIO_PORTRAIT = "4:5";

    /**
     * 服装素材库固定尺寸：2:3 → 1024x1536
     */
    private static final String SIZE_COSTUME = "1024x1536";

    private static final String RATIO_COSTUME = "2:3";

    /**
     * 姿态库固定尺寸：3:4 → 1152x1536
     */
    private static final String SIZE_POSE = "1152x1536";

    private static final String RATIO_POSE = "3:4";

    /**
     * 缩略图（预览图）处理参数配置键。
     * <p>
     * 可在「后台 → 系统配置」页面自行修改，默认值见 {@link #THUMB_PROCESS_SUFFIX}。
     */
    private static final String THUMB_PROCESS_CONFIG_KEY = "material_thumb_oss_process";

    /**
     * 缩略图（预览图）处理参数默认值。
     * <p>
     * 说明：{@code x-oss-process=style/rawimg} 依赖 OSS 桶中名为 {@code compress} 的图片样式，
     * 需先在阿里云 OSS 控制台 → 数据管理 → 图片处理 → 样式管理 中自行添加该样式。
     */
    private static final String THUMB_PROCESS_SUFFIX = "?x-oss-process=style/rawimg";

    /**
     * 最大参考图数量
     */
    private static final int MAX_REFERENCE = 5;

    // ==================== gpt-image-2 提示词 ====================

    /**
     * 生成人物素材库（肖像）提示词
     */
    private static final String PROMPT_PORTRAIT =
            "参考该图生成该人物以下风格的肖像：清透自然的妆容、柔和均匀的光线，以及简洁的正面构图近距离，写实摄影风格，直视镜头，自然细腻的皮肤纹理，露肩构图，头部与双肩居中，浅灰白色纯净背景，柔和均匀的漫射光，低对比度，淡雅暖色调，明亮通透，简洁日系美容摄影，高分辨率，真实照片质感";

    /**
     * 生成服装素材库（隐形模特）提示词。
     * <p>
     * 这是兜底文案；实际下发给图像模型的提示词会由
     * {@link #buildCostumePrompt(CostumeItems)} 追加「参考图实物清单」、
     * 「禁止出现的单品清单」与「裸露 / 裁切部位处理规则」。
     */
    private static final String PROMPT_COSTUME =
            "参考该图生成该人物的隐形模特服装展示图：极简浅灰纯色背景，正面全身居中构图，无头、无手、无真人身体，"
                    + "仅展示参考图中穿着的服装本身（衣、裤、裙、连体衣、腰带、袜、鞋），服装一律完整保留，不得省略任何一件。"
                    + "随身物品不属于服装，包、项链、耳环、戒指、帽子、围巾、丝巾、手套、手表、眼镜等一律不要出现。"
                    + "严格以参考图中实际出现的服饰为准；若参考图中没有丝袜、袜子或鞋子，则不要添加、不要臆造、不要补全。"
                    + "参考图中裸露的皮肤部分、以及参考图里被裁切没拍到的部分，处理成与背景一致的空白，不要臆造补全。"
                    + "整体质感接近时尚电商棚拍图，光线均匀柔和，服装版型与参考图一致，画面干净无杂物。";

    // ==================== 服装单品核对（防止凭空生成丝袜等） ====================

    /**
     * 服装素材生成时需要核对的候选单品（属于服装，参考图里有就必须保留）。
     * <p>
     * 两类都需要核对：
     * <ul>
     *     <li>腿部 / 足部：图像模型最容易「补全」出来的部位（丝袜 / 袜子 / 鞋子）；</li>
     *     <li>腰带 / 皮带：系在裙裤上的服装构件，隐形模特容易把它当成身体的一部分抹掉。</li>
     * </ul>
     */
    private static final List<String> COSTUME_KEEP_ITEMS = Collections.unmodifiableList(Arrays.asList(
            // 腿部 / 足部
            "丝袜", "连裤袜", "吊带袜", "过膝袜", "中筒袜", "短袜", "船袜", "打底裤",
            "高跟鞋", "运动鞋", "平底鞋", "靴子", "拖鞋", "凉鞋",
            // 腰带 / 皮带（系在服装上的构件，属于服装）
            "腰带", "皮带"));

    /**
     * 随身配件候选（不属于服装，参考图里有也要从生成图中剔除）。
     * <p>
     * 生成的是「服装图」，这些只是人物身上的随身物品 / 装饰物，不属于服装本体，
     * 若保留会让素材库变成穿搭图。如需保留某几件，直接从这里移除对应词即可。
     * <p>
     * 「包」用具体写法匹配（见 {@link #COSTUME_BAG_ITEMS}），避免把「包臀裙」误判成包。
     */
    private static final List<String> COSTUME_DROP_ITEMS = Collections.unmodifiableList(Arrays.asList(
            "手提包", "斜挎包", "双肩包", "背包", "腰包", "托特包", "腋下包", "手包", "坤包",
            "项链", "耳环", "戒指", "帽子", "棒球帽", "贝雷帽",
            "围巾", "丝巾", "手套", "手表", "胸针", "眼镜"));

    /**
     * 含「包」字但属于服装的说法，用于避免把包臀裙误判成包。
     */
    private static final List<String> COSTUME_KEEP_EXCEPTIONS = Collections.unmodifiableList(Arrays.asList(
            "包臀", "包裹", "包身", "包边", "包筒", "包脚", "包肩", "包脸", "包头"));

    /**
     * 袜类候选（模型只说了「袜子」这类泛称时按整组处理）。
     */
    private static final List<String> COSTUME_SOCK_ITEMS = Collections.unmodifiableList(Arrays.asList(
            "丝袜", "连裤袜", "吊带袜", "过膝袜", "中筒袜", "短袜", "船袜", "打底裤"));

    /**
     * 鞋类候选（模型只说了「鞋子」这类泛称时按整组处理）。
     */
    private static final List<String> COSTUME_SHOE_ITEMS = Collections.unmodifiableList(Arrays.asList(
            "高跟鞋", "运动鞋", "平底鞋", "靴子", "拖鞋", "凉鞋"));

    /**
     * 腰带组：「腰带」「皮带」视为同一件，避免实物清单与禁清单自相矛盾。
     */
    private static final List<String> COSTUME_BELT_ITEMS = Collections.unmodifiableList(Arrays.asList(
            "腰带", "皮带"));

    /**
     * 包组（属于随身配件，一律剔除）。
     */
    private static final List<String> COSTUME_BAG_ITEMS = Collections.unmodifiableList(Arrays.asList(
            "包", "手提包", "斜挎包", "双肩包", "背包", "腰包", "托特包", "腋下包", "手包", "坤包"));

    /**
     * 帽子组（属于随身配件，一律剔除）。
     */
    private static final List<String> COSTUME_HAT_ITEMS = Collections.unmodifiableList(Arrays.asList(
            "帽子", "棒球帽", "贝雷帽"));

    /**
     * 单品同义写法归一（key 会被替换成 value）。
     */
    private static final Map<String, String> COSTUME_ITEM_ALIAS = Collections.unmodifiableMap(
            new LinkedHashMap<String, String>() {
                {
                    put("皮带", "腰带");
                    put("腰封", "腰带");
                    put("背带包", "包");
                    put("手袋", "包");
                    put("手拿包", "包");
                }
            });

    /**
     * 参与单品核对的参考图数量上限（取前 N 张，避免额外等待过久）。
     */
    private static final int COSTUME_ANALYZE_MAX_IMAGES = 3;

    /**
     * 服装素材生成的最大尝试次数（生成 → 校验 → 纠错重试）。
     */
    private static final int COSTUME_MAX_ATTEMPTS = 2;

    /**
     * 参考图单品核对提示词（系统）。
     */
    private static final String COSTUME_ITEM_SYSTEM_PROMPT =
            "你是时尚实拍图的服装单品核对助手。请严格依据用户提供的参考图，判断候选单品在图中是否真实出现，"
                    + "区分「服装」与「随身配件」，并指出参考图被裁切、没有拍到的身体部位。\n"
                    + "只输出一个 JSON 对象，不要输出任何解释文字，格式为："
                    + "{\"worn\":[],\"accessories\":[],\"present\":[],\"absent\":[],\"cropped\":[]}。\n"
                    + "worn：图中真实穿着的服装单品（中文名，尽量带颜色，如「白色衬衫」「黑色包臀裙」「黑色皮质腰带」「肉色丝袜」），按上到下顺序；\n"
                    + "accessories：图中的随身配件（包、斜挎包、项链、耳环、戒指、帽子、围巾、丝巾、手套、手表、胸针、眼镜），用候选词原词；\n"
                    + "present：服装类候选单品中确实出现在图里的，必须使用候选清单里的原词；\n"
                    + "absent：服装类候选单品中图中没有出现的；\n"
                    + "cropped：参考图中被裁切、没拍到或看不清的身体部位（如「脚」「脚踝」「手」「头部」），整个人都拍到则为空数组；\n"
                    + "判断必须保守：裸腿、皮肤、腿部阴影、地面投影都不算丝袜；看不清、被遮挡的单品一律算 absent；\n"
                    + "重点一：丝袜、袜子本身属于服装，只要拍到就必须算存在并写进 worn，哪怕只拍到一半（脚被裁掉）也一样；\n"
                    + "重点二：腰带、皮带是系在裙裤上的服装构件，属于服装，必须写进 worn，不允许遗漏；\n"
                    + "重点三：包、项链、帽子、围巾、手套、手表这类随身配件不属于服装，只能写进 accessories，绝不能写进 worn；\n"
                    + "全部使用简体中文。";

    /**
     * 参考图单品核对提示词（用户）。
     */
    private static final String COSTUME_ITEM_USER_PROMPT =
            "请核对这张实拍参考图中的服装与随身配件。\n"
                    + "服装类候选清单（属于服装，需要保留）：丝袜、连裤袜、吊带袜、过膝袜、中筒袜、短袜、船袜、打底裤、"
                    + "高跟鞋、运动鞋、平底鞋、靴子、拖鞋、凉鞋、腰带、皮带。\n"
                    + "随身配件候选清单（不属于服装，需要剔除）：包、斜挎包、双肩包、手提包、项链、耳环、戒指、"
                    + "帽子、棒球帽、贝雷帽、围巾、丝巾、手套、手表、胸针、眼镜。";

    /**
     * 生成图单品一致性校验提示词（系统）。
     */
    private static final String COSTUME_CHECK_SYSTEM_PROMPT =
            "你是时尚图库的一致性核对助手。请对比参考图服装单品清单与生成的图片，找出生成图与清单不一致的地方。\n"
                    + "只输出一个 JSON 对象，不要输出任何解释文字，格式为：{\"extraItems\":[],\"missingItems\":[]}。\n"
                    + "extraItems：生成图里多出来的单品名称（如「丝袜」「短袜」「高跟鞋」「包」「项链」）；"
                    + "随身配件（包、项链、帽子、围巾、手套、手表、眼镜等）出现在生成图里也算多出来；"
                    + "若生成图与清单一致则返回空数组 []；\n"
                    + "missingItems：清单里有、但生成图里没有画出来的服装单品（如「黑色腰带」「肉色丝袜」）；\n"
                    + "只列出确凿可见 / 确凿缺失的单品，阴影、褶皱、地面反光不算；参考图未拍到的部位留白是正常的，不算缺失；\n"
                    + "全部使用简体中文。";

    /**
     * 生成图单品一致性校验提示词（用户），%s 为参考图服装单品清单。
     */
    private static final String COSTUME_CHECK_USER_PROMPT =
            "参考图服装单品清单：%s。请判断下面这张生成图是否多出了清单之外的服装单品或随身配件（包、项链、帽子、围巾、手套、手表、眼镜等），"
            + "或漏掉了清单里的服装单品（尤其是腰带、丝袜）。";

    /**
     * 生成姿态库提示词
     */
    private static final String PROMPT_POSE =
            "参考该图生成该人物以下风格的姿态图：用黑颜色椭圆、关节圆和中轴线搭建女性人物，保留起稿线，无需头发，而不是画成完整插画。";

    // ==================== DeepSeek 解析提示词 ====================

    private static final String ANALYSIS_SYSTEM_PORTRAIT =
            "你是时尚素材库的标签生成助手。请根据用户提供的图片，提取该人物的发型与妆容特征标签。"
                    + "只输出一个 JSON 对象，不要输出任何解释文字，格式为："
                    + "{\"hair\":\"发型描述（含发色）\",\"title\":\"中文标题\"}。"
                    + "要求：hair 形如「前短后长菱形短发波波头（黑发）」，不超过 30 字；"
                    + "title 与 hair 内容一致；全部使用简体中文，不要出现英文或日文。";

    private static final String ANALYSIS_USER_PORTRAIT =
            "请分析这张人物肖像图，给出该人物的发型标签 JSON。";

    private static final String ANALYSIS_SYSTEM_COSTUME =
            "你是时尚素材库的标签生成助手。请根据用户提供的图片，提取该套服装的标签。"
                    + "只输出一个 JSON 对象，不要输出任何解释文字，格式为："
                    + "{\"color\":\"主色调\",\"pattern\":\"图案\",\"silhouette\":\"版型廓形\",\"items\":[\"单品1\"],\"title\":\"中文标题\"}。"
                    + "要求：items 按「外层→内层→下装」顺序列出单品中文名；"
                    + "title 把颜色、图案、单品、材质等关键词用「 · 」连接，形如「黄色 · 花卉 · 吊带衫 · 开衫 · 粉色 · 褶皱 · 迷你裙 · 外套 · 象牙色」；"
                    + "全部使用简体中文。";

    private static final String ANALYSIS_USER_COSTUME =
            "请分析这张隐形模特服装图，给出该套服装的标签 JSON。";

    private static final String ANALYSIS_SYSTEM_POSE =
            "你是时尚素材库的标签生成助手。请根据用户提供的图片，提取该人物的姿态标签。"
                    + "只输出一个 JSON 对象，不要输出任何解释文字，格式为："
                    + "{\"pose\":\"姿态描述\",\"title\":\"中文标题\",\"shotScale\":\"取景范围\"}。"
                    + "要求：pose 形如「侧腰S形站立」，不超过 20 字；title 与 pose 内容一致；"
                    + "shotScale 依据图片中人体从头顶到脚部的可见范围判断，只能取「全身」「七分身」「半身」「特写」之一；"
                    + "全部使用简体中文。";

    private static final String ANALYSIS_USER_POSE =
            "请分析这张人体姿态图，给出该姿态的标签 JSON。";

    /**
     * 分类创建锁，避免并发请求重复创建「自定义」分类
     */
    private static final Object CATEGORY_LOCK = new Object();

    /**
     * 批次状态表（内存态，生成结果本身已落库到素材库）
     */
    private final ConcurrentMap<String, Batch> batches = new ConcurrentHashMap<>();

    private final GptUtil gptUtil;

    private final OssUploadService ossUploadService;

    private final DeepSeekUtil deepSeekUtil;

    private final MaterialLibraryService materialLibraryService;

    private final MaterialAiRecordService materialAiRecordService;

    private final Executor materialAiExecutor;

    private final OssConfig ossConfig;

    private final ConfigService configService;

    public MaterialAiGenerateService(GptUtil gptUtil,
                                     OssUploadService ossUploadService,
                                     DeepSeekUtil deepSeekUtil,
                                     MaterialLibraryService materialLibraryService,
                                     MaterialAiRecordService materialAiRecordService,
                                     OssConfig ossConfig,
                                     ConfigService configService,
                                     @Qualifier("materialAiExecutor") Executor materialAiExecutor) {
        this.gptUtil = gptUtil;
        this.ossUploadService = ossUploadService;
        this.deepSeekUtil = deepSeekUtil;
        this.materialLibraryService = materialLibraryService;
        this.materialAiRecordService = materialAiRecordService;
        this.ossConfig = ossConfig;
        this.configService = configService;
        this.materialAiExecutor = materialAiExecutor;
    }

    /**
     * 启动一次 AI 素材生成任务。
     *
     * @param dto 生成参数
     * @return 批次ID
     */
    public String start(MaterialAiGenerateDTO dto) {
        List<String> referenceUrls = new ArrayList<>();
        if (dto.getReferenceUrls() != null) {
            for (String url : dto.getReferenceUrls()) {
                if (StringUtils.hasText(url)) {
                    referenceUrls.add(url.trim());
                }
            }
        }
        if (referenceUrls.isEmpty()) {
            throw new IllegalArgumentException("请至少上传 1 张系列实拍图");
        }
        if (referenceUrls.size() > MAX_REFERENCE) {
            throw new IllegalArgumentException("系列实拍图最多 " + MAX_REFERENCE + " 张");
        }

        List<String> targets = normalizeTargets(dto.getTargets());
        final String model = StringUtils.hasText(dto.getModel()) ? dto.getModel().trim() : DEFAULT_MODEL;

        cleanupExpiredBatches();

        Batch batch = new Batch(UUID.randomUUID().toString().replace("-", ""), targets, referenceUrls, model);
        batches.put(batch.getBatchId(), batch);

        // 落一条生成记录（一次生成 = 一组参考图 = 一条记录），用于「AI 生成记录」列表追溯
        try {
            batch.setRecordId(materialAiRecordService.createRecord(batch.getBatchId(), referenceUrls, model, targets));
        } catch (Exception e) {
            log.error("创建素材 AI 生成记录失败: {}", e.getMessage(), e);
        }

        // 预置结果项，保证前端能看到全部目标（排队中 → 生成中 → 成功/失败）
        for (String target : targets) {
            batch.getItems().put(target, newItem(target));
        }

        for (final String target : targets) {
            try {
                materialAiExecutor.execute(() -> runTarget(batch, target, referenceUrls, model));
            } catch (Exception e) {
                log.error("素材 AI 生成任务提交失败: {}", e.getMessage());
                MaterialAiGenerateItemVO item = batch.getItems().get(target);
                if (item != null) {
                    item.setStatus("failed");
                    item.setError("系统繁忙，请稍后重试");
                }
            }
        }
        return batch.getBatchId();
    }

    /**
     * 查询批次状态。
     *
     * @param batchId 批次ID
     * @return 批次状态，不存在时返回 null
     */
    public MaterialAiGenerateStatusVO getStatus(String batchId) {
        Batch batch = batches.get(batchId);
        if (batch == null) {
            return null;
        }
        MaterialAiGenerateStatusVO vo = new MaterialAiGenerateStatusVO();
        vo.setBatchId(batch.getBatchId());
        vo.setStatus(batch.computeStatus());
        vo.setTotal(batch.getTargets().size());
        vo.setCompleted(batch.completedCount());
        vo.setConfirmedCount(batch.confirmedCount());
        vo.setError(batch.getError());

        List<MaterialAiGenerateItemVO> items = new ArrayList<>();
        for (String target : batch.getTargets()) {
            MaterialAiGenerateItemVO item = batch.getItems().get(target);
            if (item != null) {
                items.add(item);
            }
        }
        vo.setItems(items);
        return vo;
    }

    /**
     * 确认入库：把生成成功的结果写入素材库。
     * <p>
     * AI 生成只产出「待确认」结果，不会自动入库；由前端在用户点击「确认新增」后调用本方法。
     * 重复确认同一项是幂等的（不会重复入库）。
     *
     * @param batchId 批次ID
     * @param targets 需要确认的素材类型，为空表示确认全部生成成功的素材
     * @return 本次确认入库的结果项
     */
    public List<MaterialAiGenerateItemVO> confirm(String batchId, List<String> targets) {
        cleanupExpiredBatches();
        Batch batch = batches.get(batchId);
        if (batch == null) {
            throw new IllegalArgumentException("生成任务不存在或已过期");
        }
        List<MaterialAiGenerateItemVO> confirmed = new ArrayList<>();
        for (MaterialAiGenerateItemVO item : batch.getItems().values()) {
            if (targets != null && !targets.isEmpty() && !targets.contains(item.getTarget())) {
                continue;
            }
            // 只确认「生成成功且尚未入库」的项
            if (!"success".equals(item.getStatus()) || !StringUtils.hasText(item.getOriginUrl())) {
                continue;
            }
            if (Boolean.TRUE.equals(item.getConfirmed())) {
                confirmed.add(item);
                continue;
            }
            TargetSpec spec = specOf(item.getTarget());
            // 分类（自定义）：已存在则复用
            ensureCustomCategory(spec.groupType, spec.libraryType);

            MaterialAsset asset = new MaterialAsset();
            asset.setGroupType(spec.groupType);
            asset.setLibraryType(spec.libraryType);
            asset.setCategoryCode(CUSTOM_CATEGORY_CODE);
            asset.setCategoryName(CUSTOM_CATEGORY_NAME);
            asset.setSourceId("ai-" + item.getTarget() + "-" + UUID.randomUUID().toString().replace("-", ""));
            asset.setTitle(item.getTitle());
            asset.setTitleOrigin(null);
            // 自定义（AI 生成）素材：缩略图走 OSS 压缩样式，原图保持原地址
            asset.setThumbUrl(item.getImageUrl());
            asset.setFullUrl(item.getOriginUrl());
            asset.setExtra(item.getExtra());
            asset.setSortOrder(0);
            asset.setStatus(1);
            materialLibraryService.saveAsset(asset);

            item.setAssetId(asset.getId());
            item.setConfirmed(true);
            // 同步生成记录明细：标记本次生成结果已入库
            materialAiRecordService.markItemConfirmed(batch.getRecordItemIds().get(item.getTarget()),
                    asset.getId());
            confirmed.add(item);
            log.info("素材 AI 确认入库: target={}, title={}, assetId={}", item.getTarget(), item.getTitle(),
                    asset.getId());
        }
        if (confirmed.isEmpty()) {
            throw new IllegalArgumentException("没有可确认入库的素材");
        }
        // 同步记录表中的已入库数量
        try {
            materialAiRecordService.updateRecordProgress(batch.getRecordId(), batch.computeStatus(),
                    batch.completedCount(), batch.confirmedCount());
        } catch (Exception e) {
            log.error("更新素材 AI 生成记录进度失败: {}", e.getMessage());
        }
        return confirmed;
    }

    /**
     * 重新生成单个素材类型。
     * <p>
     * 复用原批次的参考图与图像模型，只重跑指定类型（例如只有人物素材不满意时单独再跑一次）。
     * 原结果会被清空，若之前已确认入库，旧素材仍保留在素材库中（不会自动删除）。
     *
     * @param batchId 批次ID
     * @param target  素材类型：portrait / costume / pose
     * @return 批次ID
     */
    public String regenerate(String batchId, String target) {
        cleanupExpiredBatches();
        Batch batch = batches.get(batchId);
        if (batch == null) {
            throw new IllegalArgumentException("生成任务不存在或已过期");
        }
        if (target == null || !TARGET_SPECS.containsKey(target)) {
            throw new IllegalArgumentException("不支持的素材类型: " + target);
        }
        MaterialAiGenerateItemVO item = batch.getItems().get(target);
        if (item == null) {
            throw new IllegalArgumentException("该批次不包含素材类型: " + target);
        }
        if ("running".equals(item.getStatus()) || "pending".equals(item.getStatus())) {
            throw new IllegalArgumentException("该素材正在生成中，请稍候");
        }
        // 重置该项结果，等待重新生成
        item.setStatus("pending");
        item.setError(null);
        item.setTitle(null);
        item.setImageUrl(null);
        item.setOriginUrl(null);
        item.setExtra(null);
        item.setAssetId(null);
        item.setConfirmed(false);
        try {
            materialAiExecutor.execute(() -> runTarget(batch, target, batch.getReferenceUrls(), batch.getModel()));
        } catch (Exception e) {
            log.error("素材 AI 重新生成任务提交失败: target={}, error={}", target, e.getMessage());
            item.setStatus("failed");
            item.setError("系统繁忙，请稍后重试");
        }
        return batchId;
    }

    /**
     * 执行单个素材类型的生成。
     */
    private void runTarget(Batch batch, String target, List<String> referenceUrls, String model) {
        TargetSpec spec = TARGET_SPECS.get(target);
        MaterialAiGenerateItemVO item = batch.getItems().get(target);
        if (item == null) {
            item = newItem(target);
            batch.getItems().put(target, item);
        }
        item.setStatus("running");
        // 尺寸按素材类型固定，不接受外部指定
        final String size = spec.getSize();

        // 追加一条生成明细（重新生成会追加新行，历史版本保留）
        final int genRound = batch.nextRound(target);
        item.setGenRound(genRound);
        Long recordItemId = null;
        if (batch.getRecordId() != null) {
            try {
                recordItemId = materialAiRecordService.createItem(batch.getRecordId(), batch.getBatchId(), target,
                        genRound);
                batch.getRecordItemIds().put(target, recordItemId);
            } catch (Exception e) {
                log.error("创建素材 AI 生成明细失败: {}", e.getMessage(), e);
            }
        }
        final Long itemId = recordItemId;

        long start = System.currentTimeMillis();
        try {
            // 姿态库只需第一张参考图（同一系列的服装、人物是一致的，姿势各不相同）
            List<String> refs = referenceUrls.size() > spec.referenceLimit
                    ? referenceUrls.subList(0, spec.referenceLimit)
                    : referenceUrls;

            // 参考图先落到内存，再以 multipart 上传给中转站。
            // 注：中转站（new-api）不解析 form 中直接传 URL 的 image 字段，会报
            // "failed to parse multipart form"，所以这里必须用文件方式提交。
            List<MultipartFile> files = new ArrayList<>(refs.size());
            for (int i = 0; i < refs.size(); i++) {
                String refUrl = refs.get(i);
                byte[] refData = downloadBytes(presign(refUrl));
                files.add(new ByteArrayMultipartFile(refData, "ref_" + i + guessExtension(refUrl)));
            }

            // 服装类：先用多模态模型核对参考图里真实存在的单品，再据此动态拼装提示词，
            // 避免图像模型凭空补全丝袜 / 袜子 / 鞋子。
            boolean costume = TARGET_COSTUME.equals(target);
            CostumeItems costumeItems = costume ? analyzeCostumeItems(files) : null;
            String prompt = costumeItems != null ? buildCostumePrompt(costumeItems) : spec.getPrompt();

            byte[] data = null;
            String contentType = null;
            CostumeMismatch mismatch = null;
            int maxAttempts = costume ? COSTUME_MAX_ATTEMPTS : 1;
            for (int attempt = 1; attempt <= maxAttempts; attempt++) {
                List<ImagePayload> payloads = gptUtil.editImage(files, prompt, size, model, 1);
                if (payloads == null || payloads.isEmpty()) {
                    throw new RuntimeException("图像接口未返回图片");
                }

                ImagePayload payload = payloads.get(0);
                data = payload.isData() ? payload.getData() : downloadBytes(payload.getUrl());
                contentType = payload.getContentType() == null ? "image/png" : payload.getContentType();
                if (!costume) {
                    break;
                }
                // 校验：生成图是否多出了参考图里没有的单品（丝袜 / 袜子 / 鞋子），
                // 或漏掉了参考图里有的单品（腰带等配饰）
                mismatch = detectMismatch(data, contentType, costumeItems);
                if (mismatch == null || (!mismatch.hasExtra() && !mismatch.hasMissing())) {
                    break;
                }
                if (attempt >= maxAttempts) {
                    log.warn("服装素材生成后仍与参考图单品不一致: extra={}, missing={}",
                            mismatch.getExtra(), mismatch.getMissing());
                    break;
                }
                log.warn("服装素材生成与参考图单品不一致，纠错重试一次: extra={}, missing={}",
                        mismatch.getExtra(), mismatch.getMissing());
                prompt = strengthenCostumePrompt(prompt, mismatch);
            }
            if (data == null) {
                throw new RuntimeException("图像接口未返回图片");
            }
            String fileName = "material/ai/" + target + "_" + UUID.randomUUID().toString().replace("-", "")
                    + extensionOf(contentType);
            String imageUrl = ossUploadService.uploadBytes(data, contentType, fileName);
            // 预览图走 OSS 压缩样式，原图保留原地址
            item.setImageUrl(buildThumbUrl(imageUrl));
            item.setOriginUrl(imageUrl);

            // DeepSeek 解析发型 / 服装 / 姿态标签
            JSONObject attributes = analyze(target, data, contentType);
            String title = buildTitle(target, attributes);
            item.setTitle(title);
            item.setExtra(buildExtra(target, attributes, costumeWarnings(mismatch)));

            // 只产出「待确认」结果，不入库；由用户确认后调用 confirm() 落库
            item.setAssetId(null);
            item.setConfirmed(false);
            item.setStatus("success");
            long cost = System.currentTimeMillis() - start;
            materialAiRecordService.updateItemResult(itemId, "success", title, item.getImageUrl(),
                    item.getOriginUrl(), item.getExtra(), null, cost);
            log.info("素材 AI 生成成功（待确认）: target={}, title={}, cost={}ms", target, title, cost);
        } catch (Exception e) {
            log.error("素材 AI 生成失败: target={}, error={}", target, e.getMessage(), e);
            item.setStatus("failed");
            item.setError(e.getMessage() == null ? e.toString() : e.getMessage());
            materialAiRecordService.updateItemResult(itemId, "failed", null, null, null, null,
                    item.getError(), System.currentTimeMillis() - start);
        } finally {
            // 同步批次进度到记录表
            try {
                materialAiRecordService.updateRecordProgress(batch.getRecordId(), batch.computeStatus(),
                        batch.completedCount(), batch.confirmedCount());
            } catch (Exception e) {
                log.error("更新素材 AI 生成记录进度失败: {}", e.getMessage());
            }
        }
    }

    /**
     * 构建素材类型对应的结果项（初始状态：排队中）。
     */
    private MaterialAiGenerateItemVO newItem(String target) {
        TargetSpec spec = specOf(target);
        MaterialAiGenerateItemVO item = new MaterialAiGenerateItemVO();
        item.setTarget(target);
        item.setTargetLabel(spec.label);
        item.setStatus("pending");
        item.setGroupType(spec.groupType);
        item.setLibraryType(spec.libraryType);
        item.setCategoryCode(CUSTOM_CATEGORY_CODE);
        item.setCategoryName(CUSTOM_CATEGORY_NAME);
        item.setSize(spec.getSize());
        item.setRatio(spec.getRatio());
        item.setConfirmed(false);
        return item;
    }

    /**
     * 调用 DeepSeek 解析图片标签。
     * <p>
     * 图片统一以 base64 传入：OSS 桶为私有读，外部服务拉取签名 URL 时
     * 签名参数会被重新编码导致 403（Failed to download image），因此不再走 URL 方式。
     * 依次尝试：base64 → 纯文本，尽量保证标签一定能生成。
     */
    private JSONObject analyze(String target, byte[] imageBytes, String contentType) {
        String systemPrompt = specOf(target).analysisSystem;
        String userPrompt = specOf(target).analysisUser;

        String content = null;
        try {
            content = deepSeekUtil.chatWithImageBase64(systemPrompt, userPrompt, imageBytes, contentType);
        } catch (Exception e) {
            log.warn("DeepSeek 图文解析(base64)失败，降级为纯文本: {}", e.getMessage());
            try {
                content = deepSeekUtil.chat(systemPrompt,
                        userPrompt + "（图片不可用，请根据提示词内容推测该素材可能具备的特征标签）");
            } catch (Exception e2) {
                log.warn("DeepSeek 纯文本解析失败: {}", e2.getMessage());
                content = null;
            }
        }
        return parseJsonObject(content);
    }

    /**
     * 服装参考图单品核对。
     * <p>
     * 图像模型（gpt-image）有很强的「补全人体」倾向：参考图里没有丝袜，
     * 它也会顺手画一双。要压制这种行为，光靠一句「不要添加」并不够，
     * 有效做法是先把参考图里<b>真实存在</b>的单品逐项核对出来，
     * 再以「实物清单 + 明确禁清单」的形式写进提示词。
     * <p>
     * 多张参考图取并集：只要任意一张里出现过的单品就算存在。
     *
     * @param files 参考图文件
     * @return 核对结果；全部分析失败时返回 null（调用方回退到固定提示词）
     */
    private CostumeItems analyzeCostumeItems(List<MultipartFile> files) {
        if (files == null || files.isEmpty()) {
            return null;
        }
        CostumeItems items = new CostumeItems();
        boolean anySuccess = false;
        int limit = Math.min(files.size(), COSTUME_ANALYZE_MAX_IMAGES);
        for (int i = 0; i < limit; i++) {
            try {
                MultipartFile file = files.get(i);
                String content = deepSeekUtil.chatWithImageBase64(COSTUME_ITEM_SYSTEM_PROMPT,
                        COSTUME_ITEM_USER_PROMPT, file.getBytes(), file.getContentType());
                JSONObject json = parseJsonObject(content);
                if (json == null || json.isEmpty()) {
                    continue;
                }
                items.addWorn(json.getJSONArray("worn"));
                items.addAccessories(json.getJSONArray("accessories"));
                items.addPresent(json.getJSONArray("present"));
                items.addCropped(json.getJSONArray("cropped"));
                anySuccess = true;
            } catch (Exception e) {
                log.warn("服装参考图单品核对失败（第 {} 张）: {}", i + 1, e.getMessage());
            }
        }
        if (!anySuccess) {
            log.warn("服装参考图单品核对全部失败，回退到固定提示词");
            return null;
        }
        items.fillAbsent();
        log.info("服装参考图单品核对完成: worn={}, accessories={}, present={}, absent={}, cropped={}",
                items.getWorn(), items.getAccessories(), items.getPresent(), items.getAbsent(), items.getCropped());
        return items;
    }

    /**
     * 依据核对结果动态拼装服装生成提示词。
     * <p>
     * 关键点：不仅说「不要加」，而是把「参考图真实存在的单品」与
     * 「参考图没有、严禁出现的单品」都列出来，模型才知道该画什么、不该画什么。
     * <p>
     * 留白规则必须按「参考图实际拍到的边界」来写：拍到的部分（哪怕是半截丝袜）要保留，
     * 没拍到的部分才留白。写成「大腿到脚踝一律留白」会把已经拍到的丝袜一起清空。
     */
    private String buildCostumePrompt(CostumeItems items) {
        StringBuilder sb = new StringBuilder(PROMPT_COSTUME);
        sb.append("\n【参考图服装单品清单（唯一依据）】");
        if (!items.getWorn().isEmpty()) {
            sb.append("画面中必须完整保留以下参考图中真实存在的服装：")
                    .append(String.join("、", items.getWorn())).append("。");
            sb.append("这些服装一件都不能省略，颜色、材质、版型都要与参考图一致；")
                    .append("其中腰带、皮带属于服装构件，必须连同形状、颜色与系在裙裤上的位置一起保留，")
                    .append("不能因为人物「隐形」而把它当成身体的一部分抹掉。");
        } else {
            sb.append("画面中只允许出现参考图中真实存在的服装。");
        }
        sb.append("\n【随身配件：不属于服装，生成图中一律不要出现】");
        if (!items.getAccessories().isEmpty()) {
            sb.append("参考图中的以下随身物品属于人物配件而不是服装，生成图中必须全部剔除：")
                    .append(String.join("、", items.getAccessories()))
                    .append("——不要画出它们本体，也不要留下轮廓、影子、背带、链子等痕迹。");
        } else {
            sb.append("包、项链、耳环、戒指、帽子、围巾、丝巾、手套、手表、胸针、眼镜等随身物品一律不要出现。");
        }
        sb.append("\n【参考图中不存在、严禁出现的服装单品】");
        if (!items.getAbsent().isEmpty()) {
            sb.append(String.join("、", items.getAbsent()))
                    .append("——这些在参考图里没有出现，画面中绝对不能出现，不能暗示、不能以半透明或轮廓形式补全；")
                    .append("若参考图中存在同类单品，只保留服装清单里写明的那一种，不得替换、改款或加配件。");
        } else {
            sb.append("参考图里没有出现的任何服装单品都不要画。");
        }
        sb.append("\n【裸露区域与裁切部位处理】");
        sb.append("参考图中裸露的皮肤（没有衣物覆盖的部分）处理成与背景一致的纯色空白。");
        if (!items.getCropped().isEmpty()) {
            sb.append("参考图中以下部位被裁切、没有拍到：").append(String.join("、", items.getCropped()))
                    .append("——这些部位在生成图中必须保持纯色空白，禁止补全；")
                    .append("例如参考图只拍到小腿、脚被裁掉，就只保留到小腿末端，末端直接结束为纯色空白，不要画出脚、脚踝或鞋子。");
            sb.append("已经拍到的衣物要一直保留到参考图的裁切处为止，不能因为「隐形」把丝袜、袜子、鞋子等已出现的单品也一并清空。");
        } else {
            sb.append("参考图没拍到的部位同样保持空白，不要臆造。");
        }
        sb.append("\n如果对某个单品是否存在没有把握，一律不要画。");
        return sb.toString();
    }

    /**
     * 校验生成图与参考图实物清单是否一致。
     * <p>
     * 既查「多出来的单品」（凭空补全的丝袜 / 鞋子），也查「漏掉的单品」（丢失的腰带等配饰）。
     *
     * @return 校验结果；校验失败时返回 null（不触发重试）
     */
    private CostumeMismatch detectMismatch(byte[] imageBytes, String contentType, CostumeItems items) {
        if (items == null) {
            return null;
        }
        try {
            String worn = items.getWorn().isEmpty() ? "（未识别出具体单品）" : String.join("、", items.getWorn());
            String content = deepSeekUtil.chatWithImageBase64(COSTUME_CHECK_SYSTEM_PROMPT,
                    String.format(COSTUME_CHECK_USER_PROMPT, worn), imageBytes, contentType);
            JSONObject json = parseJsonObject(content);
            if (json == null || json.isEmpty()) {
                return null;
            }
            List<String> extra = new ArrayList<>();
            for (Object o : arrayOrEmpty(json.getJSONArray("extraItems"))) {
                String value = o == null ? null : String.valueOf(o).trim();
                // 清单里已有（或只是同一件东西的不同叫法）就不算多出来
                if (StringUtils.hasText(value) && !items.coversWorn(value)) {
                    extra.add(value);
                }
            }
            List<String> missing = new ArrayList<>();
            for (Object o : arrayOrEmpty(json.getJSONArray("missingItems"))) {
                String value = o == null ? null : String.valueOf(o).trim();
                // 清单里已有（或只是同一件东西的不同叫法）就不算缺失；
                // 随身配件本来就不该出现在生成图里，也不算缺失
                if (StringUtils.hasText(value) && !items.coversWorn(value) && !items.isAccessory(value)) {
                    missing.add(value);
                }
            }
            return new CostumeMismatch(extra, missing);
        } catch (Exception e) {
            log.warn("服装生成图单品校验失败: {}", e.getMessage());
            return null;
        }
    }

    private List<Object> arrayOrEmpty(JSONArray arr) {
        return arr == null ? Collections.emptyList() : arr;
    }

    /**
     * 纠错重试：在原提示词后追加「上一版多出来 / 漏掉的单品必须修正」的强制要求。
     */
    private String strengthenCostumePrompt(String prompt, CostumeMismatch mismatch) {
        if (mismatch == null || (!mismatch.hasExtra() && !mismatch.hasMissing())) {
            return prompt;
        }
        StringBuilder sb = new StringBuilder(prompt);
        sb.append("\n\n【纠错要求】");
        if (mismatch.hasExtra()) {
            sb.append("上一版生成结果错误地出现了不该出现的单品：")
                    .append(String.join("、", mismatch.getExtra()))
                    .append("。本次必须彻底移除这些单品，连一丝痕迹、一点轮廓、一点背带或链子都不要保留；");
        }
        if (mismatch.hasMissing()) {
            sb.append("上一版生成结果漏掉了参考图中真实存在的服装单品：")
                    .append(String.join("、", mismatch.getMissing()))
                    .append("。本次必须把这些服装完整画出来，颜色、材质、佩戴位置都要与参考图一致。");
        }
        if (mismatch.hasExtra()) {
            sb.append("若参考图没有拍到足部单品，则足部保持纯色空白。");
        }
        return sb.toString();
    }

    /**
     * 生成素材标题。
     */
    private String buildTitle(String target, JSONObject attributes) {
        if (attributes == null || attributes.isEmpty()) {
            return defaultTitle(target);
        }
        String title;
        if (TARGET_PORTRAIT.equals(target)) {
            title = firstNonBlank(attributes.getString("hair"), attributes.getString("title"));
        } else if (TARGET_COSTUME.equals(target)) {
            title = firstNonBlank(attributes.getString("title"), joinCostumeTags(attributes));
        } else {
            title = firstNonBlank(attributes.getString("pose"), attributes.getString("title"));
        }
        title = sanitizeTitle(title);
        return StringUtils.hasText(title) ? title : defaultTitle(target);
    }

    /**
     * 服装标签兜底拼接：颜色 · 图案 · 单品...
     */
    private String joinCostumeTags(JSONObject attributes) {
        StringBuilder sb = new StringBuilder();
        appendTag(sb, attributes.getString("color"));
        appendTag(sb, attributes.getString("pattern"));
        Object items = attributes.get("items");
        if (items instanceof List) {
            for (Object item : (List<?>) items) {
                appendTag(sb, item == null ? null : String.valueOf(item));
            }
        } else if (items != null) {
            appendTag(sb, String.valueOf(items));
        }
        appendTag(sb, attributes.getString("silhouette"));
        return sb.toString();
    }

    private void appendTag(StringBuilder sb, String tag) {
        if (!StringUtils.hasText(tag)) {
            return;
        }
        String value = tag.trim();
        if (value.isEmpty()) {
            return;
        }
        if (sb.length() > 0) {
            sb.append(" · ");
        }
        sb.append(value);
    }

    /**
     * 构建扩展信息 JSON（带告警信息）。
     * <p>
     * 数据库 extra 字段为 VARCHAR(1024)，这里做长度保护。
     *
     * @param warnings 校验告警（如生成图多出了参考图没有的「丝袜」），可为 null
     */
    private String buildExtra(String target, JSONObject attributes, List<String> warnings) {
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put("aiGenerated", true);
        extra.put("target", target);
        if (attributes != null && !attributes.isEmpty()) {
            extra.putAll(attributes);
        }
        if (warnings != null && !warnings.isEmpty()) {
            extra.put("warnings", warnings);
        }
        String json = JSON.toJSONString(extra);
        if (json.length() > 1000) {
            json = json.substring(0, 1000);
        }
        return json;
    }

    /**
     * 把校验不一致信息整理成可读的告警列表（写入 extra.warnings）。
     */
    private List<String> costumeWarnings(CostumeMismatch mismatch) {
        if (mismatch == null) {
            return Collections.emptyList();
        }
        List<String> warnings = new ArrayList<>();
        if (mismatch.hasExtra()) {
            warnings.add("多出参考图没有的单品：" + String.join("、", mismatch.getExtra()));
        }
        if (mismatch.hasMissing()) {
            warnings.add("漏掉参考图已有的单品：" + String.join("、", mismatch.getMissing()));
        }
        return warnings;
    }

    /**
     * 确保「自定义」小类存在（已存在则复用，不重复创建）。
     */
    private void ensureCustomCategory(String groupType, String libraryType) {
        if (hasCustomCategory(groupType, libraryType)) {
            return;
        }
        synchronized (CATEGORY_LOCK) {
            if (hasCustomCategory(groupType, libraryType)) {
                return;
            }
            MaterialCategory category = new MaterialCategory();
            category.setGroupType(groupType);
            category.setLibraryType(libraryType);
            category.setCategoryCode(CUSTOM_CATEGORY_CODE);
            category.setCategoryName(CUSTOM_CATEGORY_NAME);
            category.setCategoryNameOrigin("Custom");
            category.setSortOrder(999);
            category.setStatus(1);
            try {
                materialLibraryService.saveCategory(category);
                log.info("已创建自定义分类: libraryType={}", libraryType);
            } catch (Exception e) {
                log.warn("创建自定义分类失败（可能已存在）: {}", e.getMessage());
            }
        }
    }

    private boolean hasCustomCategory(String groupType, String libraryType) {
        List<MaterialCategoryVO> categories = materialLibraryService.listCategories(groupType, libraryType, true);
        if (categories == null) {
            return false;
        }
        for (MaterialCategoryVO vo : categories) {
            if (CUSTOM_CATEGORY_CODE.equals(vo.getCategoryCode())) {
                return true;
            }
        }
        return false;
    }

    /**
     * 解析大模型返回的 JSON（容忍 ```json 代码块包裹）。
     */
    private JSONObject parseJsonObject(String content) {
        if (!StringUtils.hasText(content)) {
            return new JSONObject();
        }
        String text = content.trim();
        if (text.startsWith("```")) {
            text = text.replaceFirst("^```[a-zA-Z]*\\s*", "").replace("```", "").trim();
        }
        int start = text.indexOf('{');
        int end = text.lastIndexOf('}');
        if (start < 0 || end <= start) {
            log.warn("大模型返回内容无法解析为 JSON: {}", text);
            return new JSONObject();
        }
        try {
            return JSON.parseObject(text.substring(start, end + 1));
        } catch (Exception e) {
            log.warn("大模型返回内容 JSON 解析失败: {}", text);
            return new JSONObject();
        }
    }

    /**
     * 清洗标题：去除多余标点与空白。
     */
    private String sanitizeTitle(String title) {
        if (!StringUtils.hasText(title)) {
            return null;
        }
        String text = title.trim()
                .replaceAll("[，。！？、；：,.!?;:\"'“”‘’()（）\\[\\]【】]", " ")
                .replaceAll("\\s{2,}", " ")
                .trim();
        if (text.length() > 120) {
            text = text.substring(0, 120).trim();
        }
        return text;
    }

    private String defaultTitle(String target) {
        if (TARGET_PORTRAIT.equals(target)) {
            return "AI生成肖像";
        }
        if (TARGET_COSTUME.equals(target)) {
            return "AI生成服装";
        }
        return "AI生成姿态";
    }

    private String firstNonBlank(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value;
            }
        }
        return null;
    }

    /**
     * 规范化生成目标。
     */
    private List<String> normalizeTargets(List<String> targets) {
        if (targets == null || targets.isEmpty()) {
            return Arrays.asList(TARGET_PORTRAIT, TARGET_COSTUME, TARGET_POSE);
        }
        List<String> result = new ArrayList<>();
        for (String target : targets) {
            if (StringUtils.hasText(target) && TARGET_SPECS.containsKey(target.trim()) && !result.contains(target.trim())) {
                result.add(target.trim());
            }
        }
        if (result.isEmpty()) {
            return Arrays.asList(TARGET_PORTRAIT, TARGET_COSTUME, TARGET_POSE);
        }
        return result;
    }

    /**
     * OSS 私有 bucket 需要签名地址才能被外部服务拉取。
     */
    private String presign(String fullUrl) {
        if (!StringUtils.hasText(fullUrl)) {
            return fullUrl;
        }
        try {
            return ossUploadService.generatePresignedUrl(fullUrl, 600);
        } catch (Exception e) {
            log.warn("生成签名 URL 失败，使用原始地址: {}", e.getMessage());
            return fullUrl;
        }
    }

    /**
     * 下载图片字节。
     */
    private byte[] downloadBytes(String imageUrl) throws IOException {
        String normalized = imageUrl;
        if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
            normalized = "https://" + normalized;
        }
        HttpURLConnection conn = (HttpURLConnection) new URL(normalized).openConnection();
        conn.setRequestProperty("Referer", refererUrl());
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(120000);
        try (InputStream is = conn.getInputStream()) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int len;
            while ((len = is.read(buffer)) != -1) {
                baos.write(buffer, 0, len);
            }
            return baos.toByteArray();
        } finally {
            conn.disconnect();
        }
    }

    /**
     * 构建缩略图（预览图）地址：原图地址 + OSS 压缩样式参数。
     * <p>
     * 例：https://cdn.rawchen.com/rawimg/material/ai/pose_xxx.png
     * → https://cdn.rawchen.com/rawimg/material/ai/pose_xxx.png?x-oss-process=style/rawimg
     * <p>
     * 若地址已带 x-oss-process 参数则原样返回，避免重复拼接。
     */
    private String buildThumbUrl(String originUrl) {
        if (!StringUtils.hasText(originUrl)) {
            return originUrl;
        }
        String url = originUrl.trim();
        if (url.contains("x-oss-process=")) {
            return url;
        }
        String process = thumbProcess();
        if (!StringUtils.hasText(process)) {
            return url;
        }
        process = process.trim();
        if (!process.startsWith("?") && !process.startsWith("/")) {
            process = "?" + process;
        }
        return url + process;
    }

    /**
     * 读取缩略图处理参数（可在「后台 → 系统配置」页面自行修改）。
     */
    private String thumbProcess() {
        String value = configService.getConfigValue(THUMB_PROCESS_CONFIG_KEY, THUMB_PROCESS_SUFFIX);
        return value == null ? THUMB_PROCESS_SUFFIX : value;
    }

    /**
     * CDN Referer（部分 CDN 开启了防盗链时需要）。
     */
    private String refererUrl() {
        String domain = ossConfig == null ? null : ossConfig.getCustomDomain();
        if (domain == null || domain.trim().isEmpty()) {
            return "https://cdn.rawchen.com";
        }
        String value = domain.trim();
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "https://" + value;
        }
        return value;
    }

    /**
     * 根据地址猜测扩展名。
     */
    private String guessExtension(String url) {
        if (!StringUtils.hasText(url)) {
            return ".jpg";
        }
        String path = url;
        int queryIndex = path.indexOf('?');
        if (queryIndex > 0) {
            path = path.substring(0, queryIndex);
        }
        String lower = path.toLowerCase();
        if (lower.endsWith(".png")) {
            return ".png";
        }
        if (lower.endsWith(".webp")) {
            return ".webp";
        }
        return ".jpg";
    }

    /**
     * 根据 MIME 类型猜测扩展名。
     */
    private String extensionOf(String contentType) {
        if (contentType == null) {
            return ".png";
        }
        String lower = contentType.toLowerCase();
        if (lower.contains("webp")) {
            return ".webp";
        }
        if (lower.contains("jpeg") || lower.contains("jpg")) {
            return ".jpg";
        }
        return ".png";
    }

    /**
     * 根据扩展名猜测 MIME 类型。
     */
    private static String guessContentType(String filename) {
        if (filename == null) {
            return "image/jpeg";
        }
        String lower = filename.toLowerCase();
        if (lower.endsWith(".png")) {
            return "image/png";
        }
        if (lower.endsWith(".webp")) {
            return "image/webp";
        }
        return "image/jpeg";
    }

    /**
     * 获取素材类型配置。
     */
    private TargetSpec specOf(String target) {
        TargetSpec spec = TARGET_SPECS.get(target);
        return spec == null ? TARGET_SPECS.get(TARGET_PORTRAIT) : spec;
    }

    /**
     * 清理过期的批次记录。
     */
    private void cleanupExpiredBatches() {
        long expireBefore = System.currentTimeMillis() - 2 * 60 * 60 * 1000L;
        batches.entrySet().removeIf(entry -> entry.getValue().getCreatedAt() < expireBefore);
    }

    /**
     * 服装参考图单品核对结果。
     * <ul>
     *     <li>{@code worn}：参考图中真实穿着的服装与配饰（用于提示词里的「实物清单」）；</li>
     *     <li>{@code present}：候选单品中确实存在的（丝袜 / 袜子 / 鞋子 / 腰带等）；</li>
     *     <li>{@code absent}：候选单品中参考图没有的，即「严禁出现清单」；</li>
     *     <li>{@code cropped}：参考图中被裁切、没拍到的部位，生成图中这些部位要留白。</li>
     * </ul>
     */
    private static final class CostumeItems {

        /**
         * 参考图中真实穿着的服装与配饰单品
         */
        private final List<String> worn = new ArrayList<>();

        /**
         * 候选单品中确认存在的
         */
        private final Set<String> present = new LinkedHashSet<>();

        /**
         * 候选单品中确认不存在的
         */
        private final List<String> absent = new ArrayList<>();

        /**
         * 参考图中被裁切、没有拍到的部位
         */
        private final List<String> cropped = new ArrayList<>();

        /**
         * 参考图中的随身配件（不属于服装，生成图中要剔除）
         */
        private final Set<String> accessories = new LinkedHashSet<>();

        /**
         * 合并参考图中被裁切 / 没拍到的部位。
         */
        void addCropped(JSONArray arr) {
            if (arr == null) {
                return;
            }
            for (Object o : arr) {
                String value = o == null ? null : String.valueOf(o).trim();
                if (StringUtils.hasText(value) && !cropped.contains(value)) {
                    cropped.add(value);
                }
            }
        }

        /**
         * 合并参考图中真实穿着的单品。
         */
        void addWorn(JSONArray arr) {
            if (arr == null) {
                return;
            }
            for (Object o : arr) {
                String value = o == null ? null : String.valueOf(o).trim();
                if (!StringUtils.hasText(value)) {
                    continue;
                }
                // 随身配件不属于服装，不能进服装清单（模型误分类时在此纠正）
                if (markAccessory(value)) {
                    continue;
                }
                if (!worn.contains(value)) {
                    worn.add(value);
                }
                // 实物清单里提到的候选单品同样算「存在」，避免实物清单与禁清单自相矛盾
                markPresent(value);
            }
        }

        /**
         * 合并候选单品中「存在」的项。
         */
        void addPresent(JSONArray arr) {
            if (arr == null) {
                return;
            }
            for (Object o : arr) {
                String value = o == null ? null : String.valueOf(o).trim();
                if (!StringUtils.hasText(value)) {
                    continue;
                }
                if (markAccessory(value)) {
                    continue;
                }
                markPresent(value);
            }
        }

        /**
         * 合并参考图中的随身配件（不属于服装，生成图中要剔除）。
         */
        void addAccessories(JSONArray arr) {
            if (arr == null) {
                return;
            }
            for (Object o : arr) {
                String value = o == null ? null : String.valueOf(o).trim();
                if (StringUtils.hasText(value)) {
                    markAccessory(value);
                }
            }
        }

        /**
         * 把模型给出的单品写法归一到候选词（仅服装类）。
         * <p>
         * 模型可能给出「肉色连裤袜」这类带修饰的写法，这里做包含匹配；
         * 只说了「袜子」「鞋子」「腰带」这类泛称时，按整组处理。
         */
        private void markPresent(String value) {
            boolean matched = false;
            for (String candidate : COSTUME_KEEP_ITEMS) {
                if (value.contains(candidate)) {
                    present.add(candidate);
                    present.addAll(sameGroup(candidate));
                    matched = true;
                }
            }
            if (matched) {
                return;
            }
            if (value.contains("袜")) {
                present.addAll(COSTUME_SOCK_ITEMS);
            } else if (value.contains("鞋")) {
                present.addAll(COSTUME_SHOE_ITEMS);
            } else if (value.contains("腰") || value.contains("皮带")) {
                present.addAll(COSTUME_BELT_ITEMS);
            }
        }

        /**
         * 判断并登记随身配件。
         *
         * @return true 表示该单品属于随身配件（不属于服装）
         */
        private boolean markAccessory(String value) {
            for (String candidate : COSTUME_DROP_ITEMS) {
                if (value.contains(candidate)) {
                    accessories.add(normalizeDrop(candidate));
                    return true;
                }
            }
            // 泛称「包」：需要排除「包臀裙」「包裹裙」这类服装说法
            if (value.contains("包") && !containsAny(value, COSTUME_KEEP_EXCEPTIONS)) {
                accessories.add("包");
                return true;
            }
            return false;
        }

        private static boolean containsAny(String value, List<String> keys) {
            for (String key : keys) {
                if (value.contains(key)) {
                    return true;
                }
            }
            return false;
        }

        /**
         * 随身配件归一：包、帽子等只记一个代表词，提示词里不会刷出一长串同义词。
         */
        private static String normalizeDrop(String candidate) {
            if (COSTUME_BAG_ITEMS.contains(candidate)) {
                return "包";
            }
            if (COSTUME_HAT_ITEMS.contains(candidate)) {
                return "帽子";
            }
            return candidate;
        }

        /**
         * 同一件东西的不同候选写法（如「腰带」「皮带」）。
         */
        private static List<String> sameGroup(String candidate) {
            if (COSTUME_BELT_ITEMS.contains(candidate)) {
                return COSTUME_BELT_ITEMS;
            }
            return Collections.emptyList();
        }

        /**
         * 判断某个名称是否属于随身配件（校验时用于区分「多出来」与「漏掉」）。
         */
        boolean isAccessory(String value) {
            if (!StringUtils.hasText(value)) {
                return false;
            }
            for (String candidate : COSTUME_DROP_ITEMS) {
                if (value.contains(candidate)) {
                    return true;
                }
            }
            return value.contains("包") && !containsAny(value, COSTUME_KEEP_EXCEPTIONS);
        }

        /**
         * 计算「参考图中没有出现」的服装类候选单品。
         */
        void fillAbsent() {
            absent.clear();
            for (String candidate : COSTUME_KEEP_ITEMS) {
                if (!present.contains(candidate)) {
                    absent.add(candidate);
                }
            }
        }

        /**
         * 判断某个单品名是否已被参考图实物清单覆盖（用于过滤校验误报）。
         * <p>
         * 同一件东西的不同叫法（皮带 / 腰带）视为已覆盖。
         */
        boolean coversWorn(String value) {
            if (!StringUtils.hasText(value)) {
                return false;
            }
            String target = normalizeItem(value);
            for (String item : worn) {
                String normalized = normalizeItem(item);
                if (normalized.contains(target) || target.contains(normalized)) {
                    return true;
                }
            }
            return false;
        }

        /**
         * 单品名归一：把同义写法统一，避免把「皮带」误判成漏掉了「腰带」。
         */
        private static String normalizeItem(String value) {
            String text = value == null ? "" : value.trim();
            for (String alias : COSTUME_ITEM_ALIAS.keySet()) {
                text = text.replace(alias, COSTUME_ITEM_ALIAS.get(alias));
            }
            return text;
        }

        List<String> getWorn() {
            return worn;
        }

        Set<String> getPresent() {
            return present;
        }

        List<String> getAbsent() {
            return absent;
        }

        List<String> getCropped() {
            return cropped;
        }

        Set<String> getAccessories() {
            return accessories;
        }
    }

    /**
     * 生成图与参考图实物清单的差异。
     */
    private static final class CostumeMismatch {

        /**
         * 生成图多出来的单品
         */
        private final List<String> extra;

        /**
         * 生成图漏掉的单品
         */
        private final List<String> missing;

        CostumeMismatch(List<String> extra, List<String> missing) {
            this.extra = extra == null ? Collections.emptyList() : extra;
            this.missing = missing == null ? Collections.emptyList() : missing;
        }

        boolean hasExtra() {
            return !extra.isEmpty();
        }

        boolean hasMissing() {
            return !missing.isEmpty();
        }

        List<String> getExtra() {
            return extra;
        }

        List<String> getMissing() {
            return missing;
        }
    }

    /**
     * 素材类型配置。
     */
    private static final class TargetSpec {

        private final String target;

        private final String label;

        private final String groupType;

        private final String libraryType;

        private final String prompt;

        /**
         * 固定生成尺寸（宽x高）
         */
        private final String size;

        /**
         * 画面比例
         */
        private final String ratio;

        /**
         * 参考图数量上限（姿态库只需要第一张）
         */
        private final int referenceLimit;

        private final String analysisSystem;

        private final String analysisUser;

        TargetSpec(String target, String label, String groupType, String libraryType, String prompt,
                   String size, String ratio, int referenceLimit,
                   String analysisSystem, String analysisUser) {
            this.target = target;
            this.label = label;
            this.groupType = groupType;
            this.libraryType = libraryType;
            this.prompt = prompt;
            this.size = size;
            this.ratio = ratio;
            this.referenceLimit = referenceLimit;
            this.analysisSystem = analysisSystem;
            this.analysisUser = analysisUser;
        }

        String getTarget() {
            return target;
        }

        String getLabel() {
            return label;
        }

        String getGroupType() {
            return groupType;
        }

        String getLibraryType() {
            return libraryType;
        }

        String getPrompt() {
            return prompt;
        }

        String getSize() {
            return size;
        }

        String getRatio() {
            return ratio;
        }

        int getReferenceLimit() {
            return referenceLimit;
        }

        String getAnalysisSystem() {
            return analysisSystem;
        }

        String getAnalysisUser() {
            return analysisUser;
        }
    }

    private static final Map<String, TargetSpec> TARGET_SPECS = buildTargetSpecs();

    private static Map<String, TargetSpec> buildTargetSpecs() {
        Map<String, TargetSpec> specs = new LinkedHashMap<>();
        // 人物素材库：4:5 → 1024x1280
        specs.put(TARGET_PORTRAIT, new TargetSpec(TARGET_PORTRAIT, "人物素材库", "portrait", "portrait_face",
                PROMPT_PORTRAIT, SIZE_PORTRAIT, RATIO_PORTRAIT, MAX_REFERENCE,
                ANALYSIS_SYSTEM_PORTRAIT, ANALYSIS_USER_PORTRAIT));
        // 服装素材库：2:3 → 1024x1536
        specs.put(TARGET_COSTUME, new TargetSpec(TARGET_COSTUME, "服装素材库", "costume", "costume_real",
                PROMPT_COSTUME, SIZE_COSTUME, RATIO_COSTUME, MAX_REFERENCE,
                ANALYSIS_SYSTEM_COSTUME, ANALYSIS_USER_COSTUME));
        // 姿态库：3:4 → 1152x1536；同一系列的参考图人物一致、姿势各异，只需取第一张参考图
        specs.put(TARGET_POSE, new TargetSpec(TARGET_POSE, "姿态库", "pose", "pose",
                PROMPT_POSE, SIZE_POSE, RATIO_POSE, 1,
                ANALYSIS_SYSTEM_POSE, ANALYSIS_USER_POSE));
        return Collections.unmodifiableMap(specs);
    }

    /**
     * 生成批次。
     * <p>
     * 批次状态与完成数量都由各结果项实时派生（不再用计数器累加），
     * 这样单类重新生成时计数能自动回退，不会出现重复累加。
     */
    public static class Batch {

        private final String batchId;

        private final long createdAt = System.currentTimeMillis();

        private final List<String> targets;

        /**
         * 原批次的参考图（重新生成时复用）
         */
        private final List<String> referenceUrls;

        /**
         * 原批次的图像模型（重新生成时复用）
         */
        private final String model;

        private final ConcurrentMap<String, MaterialAiGenerateItemVO> items = new ConcurrentHashMap<>();

        /**
         * 生成记录表主键（一组参考图 = 一条记录）
         */
        private volatile Long recordId;

        /**
         * 各素材类型的生成轮次计数（重新生成时递增）
         */
        private final ConcurrentMap<String, Integer> rounds = new ConcurrentHashMap<>();

        /**
         * 各素材类型当前轮次对应的生成明细ID（确认入库时回写）
         */
        private final ConcurrentMap<String, Long> recordItemIds = new ConcurrentHashMap<>();

        private volatile String error;

        Batch(String batchId, List<String> targets, List<String> referenceUrls, String model) {
            this.batchId = batchId;
            this.targets = targets;
            this.referenceUrls = referenceUrls;
            this.model = model;
        }

        /**
         * 取下一个生成轮次（1=首次）
         */
        int nextRound(String target) {
            return rounds.merge(target, 1, Integer::sum);
        }

        public Long getRecordId() {
            return recordId;
        }

        public void setRecordId(Long recordId) {
            this.recordId = recordId;
        }

        public ConcurrentMap<String, Integer> getRounds() {
            return rounds;
        }

        public ConcurrentMap<String, Long> getRecordItemIds() {
            return recordItemIds;
        }

        public String getBatchId() {
            return batchId;
        }

        public long getCreatedAt() {
            return createdAt;
        }

        public List<String> getTargets() {
            return targets;
        }

        public List<String> getReferenceUrls() {
            return referenceUrls;
        }

        public String getModel() {
            return model;
        }

        public ConcurrentMap<String, MaterialAiGenerateItemVO> getItems() {
            return items;
        }

        /**
         * 已完成（生成成功或失败）的数量
         */
        int completedCount() {
            int count = 0;
            for (MaterialAiGenerateItemVO item : items.values()) {
                if (isFinished(item.getStatus())) {
                    count++;
                }
            }
            return count;
        }

        /**
         * 已确认入库的数量
         */
        int confirmedCount() {
            int count = 0;
            for (MaterialAiGenerateItemVO item : items.values()) {
                if (Boolean.TRUE.equals(item.getConfirmed())) {
                    count++;
                }
            }
            return count;
        }

        /**
         * 批次状态：全部结果项都进入终态才算结束（此时等待用户确认入库）
         */
        String computeStatus() {
            if (items.isEmpty()) {
                return "pending";
            }
            for (MaterialAiGenerateItemVO item : items.values()) {
                if (!isFinished(item.getStatus())) {
                    return "running";
                }
            }
            return "done";
        }

        public String getError() {
            return error;
        }

        public void setError(String error) {
            this.error = error;
        }
    }

    /**
     * 结果项是否已进入终态（生成成功或失败）。
     */
    private static boolean isFinished(String status) {
        return "success".equals(status) || "failed".equals(status);
    }

    /**
     * 内存版 MultipartFile，用于把远程参考图转成图像接口需要的上传文件。
     */
    private static final class ByteArrayMultipartFile implements MultipartFile {

        private final byte[] content;

        private final String filename;

        private final String contentType;

        ByteArrayMultipartFile(byte[] content, String filename) {
            this.content = content == null ? new byte[0] : content;
            this.filename = filename;
            this.contentType = guessContentType(filename);
        }

        @Override
        public String getName() {
            return "image";
        }

        @Override
        public String getOriginalFilename() {
            return filename;
        }

        @Override
        public String getContentType() {
            return contentType;
        }

        @Override
        public boolean isEmpty() {
            return content.length == 0;
        }

        @Override
        public long getSize() {
            return content.length;
        }

        @Override
        public byte[] getBytes() {
            return content;
        }

        @Override
        public InputStream getInputStream() {
            return new ByteArrayInputStream(content);
        }

        @Override
        public void transferTo(File dest) throws IOException {
            try (OutputStream os = new FileOutputStream(dest)) {
                os.write(content);
            }
        }
    }
}