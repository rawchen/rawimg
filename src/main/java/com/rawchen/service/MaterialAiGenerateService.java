package com.rawchen.service;

import com.alibaba.fastjson.JSON;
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
import java.util.List;
import java.util.Map;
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
     * 生成服装素材库（隐形模特）提示词
     */
    private static final String PROMPT_COSTUME =
            "参考该图生成该人物的隐形模特服装展示图：极简浅灰纯色背景，正面全身居中构图，无头、无手、无真人身体，仅展示服装本身。严格以参考图中实际出现的服饰为准，完整保留参考图中已有的衣物、袜子、丝袜、鞋子等单品；若参考图中没有丝袜、袜子或鞋子，则不要添加、不要臆造、不要补全。中间的空白人体大腿区域明确成空白透明悬浮。整体质感接近时尚电商棚拍图，光线均匀柔和，服装版型与参考图一致，画面干净无杂物。";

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
                byte[] data = downloadBytes(presign(refUrl));
                files.add(new ByteArrayMultipartFile(data, "ref_" + i + guessExtension(refUrl)));
            }

            List<ImagePayload> payloads = gptUtil.editImage(files, spec.prompt, size, model, 1);
            if (payloads == null || payloads.isEmpty()) {
                throw new RuntimeException("图像接口未返回图片");
            }

            ImagePayload payload = payloads.get(0);
            byte[] data = payload.isData() ? payload.getData() : downloadBytes(payload.getUrl());
            String contentType = payload.getContentType() == null ? "image/png" : payload.getContentType();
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
            item.setExtra(buildExtra(target, attributes));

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
     * 构建扩展信息 JSON。
     * <p>
     * 数据库 extra 字段为 VARCHAR(1024)，这里做长度保护。
     */
    private String buildExtra(String target, JSONObject attributes) {
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put("aiGenerated", true);
        extra.put("target", target);
        if (attributes != null && !attributes.isEmpty()) {
            extra.putAll(attributes);
        }
        String json = JSON.toJSONString(extra);
        if (json.length() > 1000) {
            json = json.substring(0, 1000);
        }
        return json;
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