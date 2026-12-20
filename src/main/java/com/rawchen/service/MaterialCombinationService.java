package com.rawchen.service;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rawchen.config.OssConfig;
import com.rawchen.dto.MaterialCombinationAnalyzeDTO;
import com.rawchen.dto.MaterialCombinationGenerateDTO;
import com.rawchen.dto.MaterialCombinationItemDTO;
import com.rawchen.dto.PageResponse;
import com.rawchen.entity.MaterialAsset;
import com.rawchen.entity.MaterialCategory;
import com.rawchen.entity.MaterialCombination;
import com.rawchen.mapper.MaterialCombinationMapper;
import com.rawchen.util.DeepSeekUtil;
import com.rawchen.util.GptUtil;
import com.rawchen.util.ImagePayload;
import com.rawchen.vo.*;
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
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;

/**
 * 组合服装服务。
 * <p>
 * 流程：
 * <ol>
 *     <li>上传多张素材图，逐张用 DeepSeek 解析出该图包含的服装单品（衬衫 / 吊带 / 外套 / 短裙 / 裤子 / 袜子 / 丝袜…）；</li>
 *     <li>每张图解析出一组单品，前端渲染成多选列表，用户跨图自由搭配；</li>
 *     <li>把搭配好的单品写成提示词，调用 gpt-image 生成「模特隐身悬浮服装」素材（2:3 · 1024x1536）；</li>
 *     <li>生成结果<b>不会自动入库</b>，由用户手动点击「确认入库」写入服装素材库（自定义小类），也可「重新生成」。</li>
 * </ol>
 * 生成过程是异步的：接口立即返回批次ID，前端轮询批次状态获取结果。
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Slf4j
@Service
public class MaterialCombinationService {

    /**
     * 服装素材库固定尺寸：2:3 → 1024x1536
     */
    public static final String SIZE_COSTUME = "1024x1536";

    /**
     * 画面比例
     */
    public static final String RATIO_COSTUME = "2:3";

    /**
     * 服装素材库（大类 / 子库）
     */
    private static final String GROUP_TYPE = "costume";

    private static final String LIBRARY_TYPE = "costume_real";

    /**
     * 自定义分类编码
     */
    private static final String CUSTOM_CATEGORY_CODE = "custom";

    /**
     * 自定义分类名称
     */
    private static final String CUSTOM_CATEGORY_NAME = "自定义";

    private static final String DEFAULT_MODEL = "gpt-image-2";

    /**
     * 最多可解析的参考图数量（同时也是图像接口的参考图上限，故与「AI 生成素材」保持一致）
     */
    private static final int MAX_REFERENCE = 5;

    /**
     * 生成时最多使用的参考图数量（图像接口参考图上限）
     */
    private static final int MAX_GENERATE_REFERENCE = 5;

    /**
     * 单张图最多解析出的单品数量
     */
    private static final int MAX_ITEMS_PER_IMAGE = 12;

    /**
     * 解析全部图片的最长等待时间（秒）
     */
    private static final int ANALYZE_TIMEOUT_SECONDS = 300;

    /**
     * 缩略图（预览图）处理参数配置键
     */
    private static final String THUMB_PROCESS_CONFIG_KEY = "material_thumb_oss_process";

    /**
     * 缩略图（预览图）处理参数默认值
     */
    private static final String THUMB_PROCESS_SUFFIX = "?x-oss-process=style/rawimg";

    /**
     * DeepSeek 解析服装单品的系统提示词
     */
    private static final String ANALYZE_SYSTEM_PROMPT =
            "你是时尚素材库的服装单品识别助手。请根据用户提供的实拍图，逐件列出图中出现的服装单品。\n"
                    + "只输出一个 JSON 对象，不要输出任何解释文字，格式为："
                    + "{\"items\":[{\"name\":\"单品名\",\"color\":\"颜色\",\"pattern\":\"图案/配色细节\",\"material\":\"材质\",\"style\":\"款式特征\"}]}。\n"
                    + "要求：\n"
                    + "- name 使用简体中文常用服装名，尽量不带颜色，如「衬衫」「吊带」「外套」「短裙」「裤子」"
                    + "「袜子」「丝袜」「T恤」「马甲」「连衣裙」「西装裤」等；\n"
                    + "- color 填主要颜色（无法判断时为空字符串）。"
                    + "【重要】一件衣服上如果同时存在两种及以上颜色，必须把颜色全部写出来，不能只写其中一种：\n"
                    + "  · 白色底红色花朵 → color 写「白底红花」，不要只写「白色」；\n"
                    + "  · 红白相间的条纹 → color 写「红白条纹色」；\n"
                    + "  · 白色拼接红色 → color 写「白红拼色」；\n"
                    + "  · 米色底蓝色格纹 → color 写「米底蓝格纹」；\n"
                    + "  · 渐变或大面积色块拼接时写「主色+辅色」，如「黑粉拼色」。\n"
                    + "  宁可写得详细也不要丢色；实在看不清就写最接近的完整配色。\n"
                    + "- pattern 填图案细节（没有印花/条纹/格纹时为空字符串），如「红色小碎花」「红白竖条纹」「纯色无图案」；\n"
                    + "- material 填主要材质（无法判断时为空字符串）；\n"
                    + "- style 填款式特征，如「宽松」「短款」「高腰」「修身」（无法判断时为空字符串）；\n"
                    + "- 一张图最多列 " + MAX_ITEMS_PER_IMAGE + " 件，按「外层→内层→上装→下装→腿部→足部」顺序排列；\n"
                    + "- 只列服装本体：包、项链、耳环、戒指、帽子、围巾、丝巾、手套、手表、胸针、眼镜等随身物品不要列；\n"
                    + "- 同一件衣服只列一次，不要把同一件的不同部位拆开列；\n"
                    + "- 全部使用简体中文。";

    /**
     * DeepSeek 解析服装单品的用户提示词
     */
    private static final String ANALYZE_USER_PROMPT =
            "请识别这张素材图里有哪些服装单品，逐件给出名称、颜色、材质与款式特征。";

    /**
     * 组合服装生成提示词（基础文案，单品清单部分动态拼装）
     */
    private static final String PROMPT_COMBINATION =
            "生成一张「隐形模特悬浮服装」素材图。画面中只有服装本身，模特完全不可见"
                    + "（无头、无手、无身体、无皮肤、无任何人体部位），"
                    + "服装按真人穿着时的轮廓、比例与层间距悬浮陈列在画面中央。";

    /**
     * 构图与人体比例要求
     * <p>
     * 重点解决：侧身不正、裙摆与鞋子挤在一起、下装过短、头身比失真等问题。
     * 用「画布百分比」明确垂直分区，是让模型真正拉开各单件间距最有效的写法。
     */
    private static final String PROMPT_COMPOSITION =
            "\n【构图与人体比例（必须严格遵守，任何一条不满足即为废图）】\n"
                    + "0. 先在脑中想象一个身高 170cm 的标准成人模特身体（只是看不见而已），"
                    + "所有服装都「穿」在这个身体上，并保持真人穿着时的层间距与高度关系。\n"
                    + "1. 视角：严格正面平视、正对镜头，画面左右对称；不要侧身、不要半侧身、不要仰拍俯拍、不要广角畸变或透视变形。\n"
                    + "2. 高度：整组服装从最上端（肩线/领口）到最下端（鞋底）的总高度占画面的 85%~90%，居中排列，上下各留 5% 左右空白；"
                    + "整组服装必须完整入镜、不得裁切；整体轮廓是修长的成人全身比例（宽高比约 1:3 ~ 1:3.5），不要矮胖、不要上下挤压。\n"
                    + "3. 比例：肩宽约 1.5 个头宽、腰臀比自然，衣长/裙长/裤长符合成人实际尺寸；"
                    + "不要出现头大身小、下装过短、鞋子过大、衣身被横向拉伸等畸形比例。\n"
                    + "4. 垂直布局（把画面高度看成 100%，自上而下分区）：\n"
                    + "   ① 0%~8%   顶部留白，完全空白，不画任何东西（画面里没有头）；\n"
                    + "   ② 8%~38%  上装区（吊带 / 衬衫 / T恤 / 外套等）；\n"
                    + "   ③ 38%~60% 下装区（短裙 / 裤子 / 外套下半段）；\n"
                    + "   ④ 60%~78% 腿部区（丝袜 / 袜子 / 光腿），这一段是必须露出来的空档；\n"
                    + "   ⑤ 78%~90% 鞋子区；\n"
                    + "   ⑥ 90%~100% 底部留白。\n"
                    + "5. 间距硬性要求：\n"
                    + "   - 上装下摆与下装腰头之间必须有一段能看见背景的空隙，约为上半身长度的 1/3；\n"
                    + "   - 下装下摆（裙摆 / 裤脚）与鞋面之间必须留出约一个小腿长度的空隙（占画面高度 12%~18%），"
                    + "裙摆与鞋子绝对不能贴住、不能重叠、不能只靠一两厘米相连；\n"
                    + "   - 外套与内搭之间同样保留层间距。\n"
                    + "   - 任何两件相邻服装之间都要看得见背景，禁止把两件衣服粘成一整块或缩短间距。\n"
                    + "6. 悬浮感：服装整体略微离开「站立位」呈悬浮陈列，但层与层之间的距离比例必须符合真实人体，"
                    + "既不要拉得过散，也不要缩得过紧。";

    /**
     * 画面与场景要求
     */
    private static final String PROMPT_SCENE =
            "\n【画面要求】极简浅灰纯色背景，除服装自身的柔和落影外无任何杂物；画面中只有服装本身，"
                    + "无头、无手、无身体、无皮肤、无任何人体部位；服装完整不裁切，各单件之间留有清晰可见的背景空隙；"
                    + "光线均匀柔和的时尚电商棚拍质感，版型与面料质感真实，高分辨率，2:3 竖版。";

    /**
     * 分类创建锁，避免并发请求重复创建「自定义」分类
     */
    private static final Object CATEGORY_LOCK = new Object();

    private final MaterialCombinationMapper combinationMapper;

    private final GptUtil gptUtil;

    private final OssUploadService ossUploadService;

    private final DeepSeekUtil deepSeekUtil;

    private final MaterialLibraryService materialLibraryService;

    private final OssConfig ossConfig;

    private final ConfigService configService;

    private final Executor materialAiExecutor;

    private final Executor materialAnalysisExecutor;

    public MaterialCombinationService(MaterialCombinationMapper combinationMapper,
                                      GptUtil gptUtil,
                                      OssUploadService ossUploadService,
                                      DeepSeekUtil deepSeekUtil,
                                      MaterialLibraryService materialLibraryService,
                                      OssConfig ossConfig,
                                      ConfigService configService,
                                      @Qualifier("materialAiExecutor") Executor materialAiExecutor,
                                      @Qualifier("materialAnalysisExecutor") Executor materialAnalysisExecutor) {
        this.combinationMapper = combinationMapper;
        this.gptUtil = gptUtil;
        this.ossUploadService = ossUploadService;
        this.deepSeekUtil = deepSeekUtil;
        this.materialLibraryService = materialLibraryService;
        this.ossConfig = ossConfig;
        this.configService = configService;
        this.materialAiExecutor = materialAiExecutor;
        this.materialAnalysisExecutor = materialAnalysisExecutor;
    }

    // ==================================================================
    // 1. 解析服装单品
    // ==================================================================

    /**
     * 解析上传的多张素材图，每张图单独解析出一组服装单品。
     *
     * @param dto 解析请求
     * @return 每张图的解析结果
     */
    public MaterialCombinationAnalyzeVO analyze(MaterialCombinationAnalyzeDTO dto) {
        List<String> urls = normalizeUrls(dto == null ? null : dto.getReferenceUrls());
        if (urls.isEmpty()) {
            throw new IllegalArgumentException("请至少上传 1 张素材图");
        }
        if (urls.size() > MAX_REFERENCE) {
            throw new IllegalArgumentException("素材图最多 " + MAX_REFERENCE + " 张");
        }

        // 并行解析：每张图一张图，互不影响；单张失败不影响其它图
        List<CompletableFuture<MaterialCombinationImageVO>> futures = new ArrayList<>(urls.size());
        for (String url : urls) {
            futures.add(CompletableFuture.supplyAsync(() -> analyzeImage(url), materialAnalysisExecutor));
        }
        List<MaterialCombinationImageVO> images = new ArrayList<>(urls.size());
        try {
            CompletableFuture.allOf(futures.toArray(new CompletableFuture[0]))
                    .get(ANALYZE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            for (CompletableFuture<MaterialCombinationImageVO> future : futures) {
                images.add(future.join());
            }
        } catch (Exception e) {
            log.warn("组合服装解析等待超时或异常: {}", e.getMessage());
            for (CompletableFuture<MaterialCombinationImageVO> future : futures) {
                if (!future.isDone() || future.isCompletedExceptionally()) {
                    continue;
                }
                images.add(future.join());
            }
            if (images.isEmpty()) {
                throw new IllegalArgumentException("素材图解析失败: " + e.getMessage());
            }
        }

        MaterialCombinationAnalyzeVO vo = new MaterialCombinationAnalyzeVO();
        vo.setImages(images);
        return vo;
    }

    /**
     * 解析单张素材图。
     */
    private MaterialCombinationImageVO analyzeImage(String url) {
        MaterialCombinationImageVO vo = new MaterialCombinationImageVO();
        vo.setUrl(url);
        vo.setItems(new ArrayList<>());
        try {
            byte[] data = downloadBytes(presign(url));
            String contentType = guessContentType(url);
            String content = deepSeekUtil.chatWithImageBase64(ANALYZE_SYSTEM_PROMPT, ANALYZE_USER_PROMPT,
                    data, contentType);
            List<MaterialCombinationItemVO> items = parseItems(content);
            vo.setItems(items);
            log.info("组合服装素材解析完成: url={}, 单品数={}", url, items.size());
        } catch (Exception e) {
            log.error("组合服装素材解析失败: url={}, error={}", url, e.getMessage(), e);
            vo.setError("解析失败: " + (e.getMessage() == null ? e.toString() : e.getMessage()));
        }
        return vo;
    }

    /**
     * 解析 DeepSeek 返回的单品列表。
     */
    private List<MaterialCombinationItemVO> parseItems(String content) {
        List<MaterialCombinationItemVO> result = new ArrayList<>();
        if (!StringUtils.hasText(content)) {
            return result;
        }
        JSONArray array = extractItemsArray(content);
        if (array == null) {
            return result;
        }
        for (int i = 0; i < array.size() && result.size() < MAX_ITEMS_PER_IMAGE; i++) {
            Object node = array.get(i);
            MaterialCombinationItemVO item;
            if (node instanceof JSONObject) {
                JSONObject obj = (JSONObject) node;
                item = new MaterialCombinationItemVO();
                item.setName(trimToNull(obj.getString("name")));
                item.setColor(trimToNull(obj.getString("color")));
                item.setPattern(trimToNull(obj.getString("pattern")));
                item.setMaterial(trimToNull(obj.getString("material")));
                item.setStyle(trimToNull(obj.getString("style")));
            } else {
                // 兼容模型直接给出字符串数组的情况
                String value = node == null ? null : trimToNull(String.valueOf(node));
                if (value == null) {
                    continue;
                }
                item = new MaterialCombinationItemVO();
                item.setName(value);
            }
            if (!StringUtils.hasText(item.getName())) {
                continue;
            }
            result.add(item);
        }
        return result;
    }

    /**
     * 从模型返回内容里取出 items 数组（容忍 ```json 代码块与纯数组）。
     */
    private JSONArray extractItemsArray(String content) {
        String text = content.trim();
        if (text.startsWith("```")) {
            text = text.replaceFirst("^```[a-zA-Z]*\\s*", "").replace("```", "").trim();
        }
        int arrayStart = text.indexOf('[');
        int arrayEnd = text.lastIndexOf(']');
        if (arrayStart >= 0 && arrayEnd > arrayStart) {
            try {
                JSONArray array = JSON.parseArray(text.substring(arrayStart, arrayEnd + 1));
                if (array != null && !array.isEmpty()) {
                    return array;
                }
            } catch (Exception e) {
                log.warn("组合服装单品数组解析失败: {}", text);
            }
        }
        int objStart = text.indexOf('{');
        int objEnd = text.lastIndexOf('}');
        if (objStart >= 0 && objEnd > objStart) {
            try {
                JSONObject json = JSON.parseObject(text.substring(objStart, objEnd + 1));
                JSONArray array = json.getJSONArray("items");
                if (array == null) {
                    array = json.getJSONArray("worn");
                }
                return array;
            } catch (Exception e) {
                log.warn("组合服装单品对象解析失败: {}", text);
            }
        }
        return null;
    }

    // ==================================================================
    // 2. 生成组合服装
    // ==================================================================

    /**
     * 提交一次组合服装生成任务。
     *
     * @param dto 生成参数
     * @return 批次ID
     */
    public String start(MaterialCombinationGenerateDTO dto) {
        List<MaterialCombinationItemDTO> selected = normalizeSelectedItems(dto == null ? null : dto.getSelectedItems());
        if (selected.isEmpty()) {
            throw new IllegalArgumentException("请至少勾选一件服装单品");
        }
        List<String> referenceUrls = normalizeUrls(dto.getReferenceUrls());
        final String model = StringUtils.hasText(dto.getModel()) ? dto.getModel().trim() : DEFAULT_MODEL;
        final String batchId = UUID.randomUUID().toString().replace("-", "");
        final String prompt = buildPrompt(selected, planReferenceSlots(referenceUrls, selected));

        MaterialCombination record = new MaterialCombination();
        record.setBatchId(batchId);
        record.setReferenceUrls(JSON.toJSONString(referenceUrls));
        record.setReferenceCount(referenceUrls.size());
        record.setImageItems(JSON.toJSONString(dto.getImages() == null ? Collections.emptyList() : dto.getImages()));
        record.setSelectedItems(JSON.toJSONString(selected));
        record.setPrompt(prompt);
        record.setModel(model);
        record.setSize(SIZE_COSTUME);
        record.setRatio(RATIO_COSTUME);
        record.setStatus("running");
        record.setConfirmed(0);
        combinationMapper.insert(record);

        final Long recordId = record.getId();
        try {
            materialAiExecutor.execute(() -> runGenerate(recordId, batchId, referenceUrls, selected, model));
        } catch (Exception e) {
            log.error("组合服装生成任务提交失败: {}", e.getMessage());
            updateFailed(recordId, "系统繁忙，请稍后重试");
        }
        return batchId;
    }

    /**
     * 执行生成任务。
     * <p>
     * 参考图在这里才真正下载，因此提示词中的「参考图N」按最终提交给图像接口的顺序重新计算，
     * 避免个别图片下载失败导致编号错位。
     */
    private void runGenerate(Long recordId, String batchId, List<String> referenceUrls,
                             List<MaterialCombinationItemDTO> selected, String model) {
        long start = System.currentTimeMillis();
        try {
            List<ReferenceSlot> slots = buildReferenceSlots(referenceUrls, selected);
            String prompt = buildPrompt(selected, slots);
            List<MultipartFile> files = new ArrayList<>();
            for (ReferenceSlot slot : slots) {
                files.add(slot.getFile());
            }
            List<ImagePayload> payloads;
            if (!files.isEmpty()) {
                // 有参考图：以参考图为视觉依据做「编辑」，再叠加提示词约束
                payloads = gptUtil.editImage(files, prompt, SIZE_COSTUME, model, 1);
            } else {
                payloads = gptUtil.generateImage(prompt, SIZE_COSTUME, model, 1);
            }
            if (payloads == null || payloads.isEmpty()) {
                throw new RuntimeException("图像接口未返回图片");
            }
            ImagePayload payload = payloads.get(0);
            byte[] data = payload.isData() ? payload.getData() : downloadBytes(payload.getUrl());
            String contentType = payload.getContentType() == null ? "image/png" : payload.getContentType();

            String fileName = "material/combination/" + batchId + "_"
                    + UUID.randomUUID().toString().replace("-", "") + extensionOf(contentType);
            String imageUrl = ossUploadService.uploadBytes(data, contentType, fileName);

            String title = buildTitle(selected);
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("aiGenerated", true);
            extra.put("target", "combination");
            extra.put("ratio", RATIO_COSTUME);
            extra.put("size", SIZE_COSTUME);
            extra.put("items", selected);
            extra.put("referenceCount", slots.size());
            List<Map<String, Object>> referenceMap = new ArrayList<>();
            for (ReferenceSlot slot : slots) {
                Map<String, Object> one = new LinkedHashMap<>();
                one.put("position", slot.getPosition());
                one.put("uploadIndex", slot.getUploadIndex());
                one.put("url", slot.getUrl());
                referenceMap.add(one);
            }
            extra.put("references", referenceMap);

            MaterialCombination update = new MaterialCombination();
            update.setId(recordId);
            update.setStatus("success");
            update.setPrompt(prompt);
            update.setTitle(title);
            update.setImageUrl(buildThumbUrl(imageUrl));
            update.setOriginUrl(imageUrl);
            update.setExtra(truncate(JSON.toJSONString(extra), 2000));
            update.setCostMs(System.currentTimeMillis() - start);
            combinationMapper.updateById(update);
            log.info("组合服装生成成功（待确认入库）: title={}, cost={}ms", title, update.getCostMs());
        } catch (Exception e) {
            log.error("组合服装生成失败: {}", e.getMessage(), e);
            updateFailed(recordId, e.getMessage() == null ? e.toString() : e.getMessage());
        }
    }

    /**
     * 标记生成失败。
     */
    private void updateFailed(Long recordId, String error) {
        if (recordId == null) {
            return;
        }
        combinationMapper.update(null, Wrappers.<MaterialCombination>lambdaUpdate()
                .eq(MaterialCombination::getId, recordId)
                .set(MaterialCombination::getStatus, "failed")
                .set(MaterialCombination::getErrorMsg, truncate(error, 1000)));
    }

    /**
     * 构造生成用的参考图「槽位」：把<b>含有已选单品</b>的素材图按上传顺序排好，
     * 并记录每一张图在图像接口请求中的位置（position）与它的上传序号（uploadIndex）。
     * <p>
     * 之所以只传「含已选单品」的图：模型最容易犯的错是把参考图里<b>没被选中</b>的衣服也画进结果
     * （例如只选了图2的吊带，却把图1的T恤一起画出来）。不传这些图可以从源头避免张冠李戴。
     * <p>
     * 提示词里的「参考图N」指的就是提交给图像接口时的第N张（position），
     * 同时在提示词中注明它对应用户上传的第几张（uploadIndex），便于人工核对。
     */
    private List<ReferenceSlot> buildReferenceSlots(List<String> referenceUrls, List<MaterialCombinationItemDTO> selected) {
        List<String> urls = pickReferenceUrls(referenceUrls, selected);
        List<ReferenceSlot> slots = new ArrayList<>();
        if (urls.isEmpty()) {
            return slots;
        }
        int uploadIndex = 0;
        for (String url : referenceUrls) {
            uploadIndex++;
            if (!StringUtils.hasText(url)) {
                continue;
            }
            String trimmed = url.trim();
            if (!urls.contains(trimmed)) {
                continue;
            }
            if (slots.size() >= MAX_GENERATE_REFERENCE) {
                break;
            }
            MultipartFile file = null;
            try {
                byte[] data = downloadBytes(presign(trimmed));
                file = new ByteArrayMultipartFile(data, "ref_" + (slots.size() + 1) + guessExtension(trimmed));
            } catch (Exception e) {
                log.warn("组合服装参考图下载失败: url={}, error={}", trimmed, e.getMessage());
            }
            // 下载失败的图不占用参考图编号（否则模型看到的编号会与提示词错位）
            if (file == null) {
                continue;
            }
            slots.add(new ReferenceSlot(slots.size() + 1, uploadIndex, trimmed, file));
        }
        return slots;
    }

    /**
     * 挑出需要提交给图像接口的参考图地址（按上传顺序）。
     * <ul>
     *     <li>优先只取「含已选单品」的图；</li>
     *     <li>单品没有来源图时，退回使用全部上传的参考图。</li>
     * </ul>
     */
    private List<String> pickReferenceUrls(List<String> referenceUrls, List<MaterialCombinationItemDTO> selected) {
        List<String> all = new ArrayList<>();
        if (referenceUrls != null) {
            for (String url : referenceUrls) {
                if (StringUtils.hasText(url)) {
                    all.add(url.trim());
                }
            }
        }
        Set<String> used = new LinkedHashSet<>();
        if (selected != null) {
            for (MaterialCombinationItemDTO item : selected) {
                if (StringUtils.hasText(item.getSourceUrl())) {
                    used.add(item.getSourceUrl().trim());
                }
            }
        }
        if (used.isEmpty()) {
            return all;
        }
        List<String> result = new ArrayList<>();
        for (String url : all) {
            if (used.contains(url)) {
                result.add(url);
            }
        }
        // 已选单品的来源图可能不在上传列表里（例如前端回填的历史数据），补进来
        for (String url : used) {
            if (!result.contains(url)) {
                result.add(url);
            }
        }
        return result;
    }

    /**
     * 只按「含已选单品的图」的顺序规划参考图编号（不下载文件），用于提交任务时先落一份提示词。
     */
    private List<ReferenceSlot> planReferenceSlots(List<String> referenceUrls, List<MaterialCombinationItemDTO> selected) {
        List<String> urls = pickReferenceUrls(referenceUrls, selected);
        List<ReferenceSlot> slots = new ArrayList<>();
        int uploadIndex = 0;
        for (String url : referenceUrls == null ? Collections.<String>emptyList() : referenceUrls) {
            uploadIndex++;
            if (!StringUtils.hasText(url)) {
                continue;
            }
            String trimmed = url.trim();
            if (!urls.contains(trimmed)) {
                continue;
            }
            if (slots.size() >= MAX_GENERATE_REFERENCE) {
                break;
            }
            slots.add(new ReferenceSlot(slots.size() + 1, uploadIndex, trimmed, null));
        }
        // 来源图不在上传列表里的情况
        for (String url : urls) {
            boolean exists = false;
            for (ReferenceSlot slot : slots) {
                if (slot.getUrl().equals(url)) {
                    exists = true;
                    break;
                }
            }
            if (!exists && slots.size() < MAX_GENERATE_REFERENCE) {
                slots.add(new ReferenceSlot(slots.size() + 1, 0, url, null));
            }
        }
        return slots;
    }

    /**
     * 拼装生成提示词。
     *
     * @param items 用户勾选的服装单品
     * @param slots 参考图槽位（决定提示词里的「参考图N」指向哪张图）
     */
    private String buildPrompt(List<MaterialCombinationItemDTO> items, List<ReferenceSlot> slots) {
        StringBuilder sb = new StringBuilder(PROMPT_COMBINATION);
        sb.append(PROMPT_COMPOSITION);
        sb.append(PROMPT_SCENE);

        // URL -> 参考图编号
        Map<String, Integer> urlToPosition = new LinkedHashMap<>();
        for (ReferenceSlot slot : slots) {
            urlToPosition.put(slot.getUrl(), slot.getPosition());
        }
        if (!slots.isEmpty()) {
            sb.append("\n【参考图说明】共 ").append(slots.size()).append(" 张参考图：");
            for (ReferenceSlot slot : slots) {
                sb.append("参考图").append(slot.getPosition());
                if (slot.getUploadIndex() > 0) {
                    sb.append("（用户上传的第").append(slot.getUploadIndex()).append("张素材图）");
                }
                sb.append("、");
            }
            sb.append("。下方清单已标注每一件单品来自哪张参考图，请严格按标注从对应参考图中取用该单品的颜色、材质与款式，")
                    .append("不要把不同参考图的单品互相混淆，也不要画清单之外的服装。");
            sb.append("\n【颜色与图案必须 1:1 复刻】清单里每一件单品的颜色、印花、条纹、格纹、拼色都"
                    + "必须与它在参考图中的样子完全一致，不得简化为相近的纯色、不得只保留主色而丢掉次要颜色或花纹、"
                    + "不得替换颜色、不得自创花纹；清单已写明「底色/主色+辅色」的款式（如「白底红花」「红白拼色」），"
                    + "生成时必须把底色与花纹都画出来。若参考图上该单品是纯色，则保持纯色。");
        }

        sb.append("\n【必须出现且只能出现以下服装单品（共 ").append(items.size()).append(" 件）】");
        int index = 1;
        for (MaterialCombinationItemDTO item : items) {
            sb.append("\n").append(index++).append(". ");
            Integer position = item.getSourceUrl() == null ? null : urlToPosition.get(item.getSourceUrl().trim());
            if (position != null) {
                sb.append("取自参考图").append(position).append(" —— ");
            }
            sb.append(describeItem(item));
        }
        sb.append("\n【严格禁止】包、斜挎包、双肩包、手提包、项链、耳环、戒指、帽子、围巾、丝巾、手套、手表、胸针、眼镜等随身物品一律不要出现；")
                .append("不要出现头部、手臂、手掌、腿、脚等人体部位；")
                .append("不要出现上面清单之外的任何服装单品，也不要替换清单中的款式或颜色；")
                .append("不要侧身、不要改变人体比例、不要把整组服装压缩变矮；")
                .append("不要把裙摆/裤脚与鞋子挤在一起或粘在一起，两者之间必须保留约一个小腿长度的空隙；")
                .append("不要把任何两件相邻服装粘成一整块；")
                .append("不要把参考图中的印花、条纹、格纹、拼色单品简化成纯色或丢掉其中一种颜色。");
        return sb.toString();
    }

    /**
     * 单品描述：颜色 · 名称（材质、款式）。
     */
    private String describeItem(MaterialCombinationItemDTO item) {
        StringBuilder sb = new StringBuilder();
        if (StringUtils.hasText(item.getColor())) {
            sb.append(item.getColor().trim());
            // 图案紧跟颜色，避免生成时被简化成纯色
            if (StringUtils.hasText(item.getPattern())) {
                sb.append("（").append(item.getPattern().trim()).append("）");
            }
            sb.append(" · ");
        } else if (StringUtils.hasText(item.getPattern())) {
            sb.append(item.getPattern().trim()).append(" · ");
        }
        sb.append(item.getName() == null ? "" : item.getName().trim());
        List<String> extra = new ArrayList<>();
        if (StringUtils.hasText(item.getMaterial())) {
            extra.add(item.getMaterial().trim());
        }
        if (StringUtils.hasText(item.getStyle())) {
            extra.add(item.getStyle().trim());
        }
        if (!extra.isEmpty()) {
            sb.append("（").append(String.join("、", extra)).append("）");
        }
        return sb.toString();
    }

    /**
     * 标题：把搭配的单品拼起来。
     */
    private String buildTitle(List<MaterialCombinationItemDTO> items) {
        List<String> parts = new ArrayList<>();
        for (MaterialCombinationItemDTO item : items) {
            StringBuilder sb = new StringBuilder();
            if (StringUtils.hasText(item.getColor())) {
                sb.append(item.getColor().trim()).append(" ");
            }
            sb.append(item.getName() == null ? "" : item.getName().trim());
            parts.add(sb.toString());
        }
        return truncate(String.join(" · ", parts), 500);
    }

    // ==================================================================
    // 3. 确认入库 / 重新生成
    // ==================================================================

    /**
     * 确认入库：把生成结果写入服装素材库（自定义小类）。
     * <p>
     * 重复确认是幂等的（不会重复入库）。
     *
     * @param batchId 批次ID
     * @return 入库后的记录
     */
    public MaterialCombinationStatusVO confirm(String batchId) {
        MaterialCombination record = requireByBatchId(batchId);
        if (!"success".equals(record.getStatus())) {
            throw new IllegalArgumentException("生成尚未成功，无法入库");
        }
        if (!StringUtils.hasText(record.getOriginUrl())) {
            throw new IllegalArgumentException("生成结果缺少图片地址，无法入库");
        }
        if (record.getConfirmed() != null && record.getConfirmed() == 1 && record.getAssetId() != null) {
            return toVO(record);
        }

        ensureCustomCategory();

        MaterialAsset asset = new MaterialAsset();
        asset.setGroupType(GROUP_TYPE);
        asset.setLibraryType(LIBRARY_TYPE);
        asset.setCategoryCode(CUSTOM_CATEGORY_CODE);
        asset.setCategoryName(CUSTOM_CATEGORY_NAME);
        asset.setSourceId("ai-combination-" + record.getBatchId());
        asset.setTitle(record.getTitle());
        asset.setTitleOrigin(null);
        asset.setThumbUrl(record.getImageUrl());
        asset.setFullUrl(record.getOriginUrl());
        asset.setExtra(record.getExtra());
        asset.setSortOrder(0);
        asset.setStatus(1);
        materialLibraryService.saveAsset(asset);

        combinationMapper.update(null, Wrappers.<MaterialCombination>lambdaUpdate()
                .eq(MaterialCombination::getId, record.getId())
                .set(MaterialCombination::getConfirmed, 1)
                .set(MaterialCombination::getAssetId, asset.getId()));
        log.info("组合服装确认入库: batchId={}, title={}, assetId={}", record.getBatchId(), record.getTitle(),
                asset.getId());
        return getStatus(batchId);
    }

    /**
     * 重新生成：复用原记录的参考图与搭配单品，只重跑图像生成。
     *
     * @param batchId 批次ID
     * @return 批次ID
     */
    public String regenerate(String batchId) {
        MaterialCombination record = requireByBatchId(batchId);
        if ("running".equals(record.getStatus()) || "pending".equals(record.getStatus())) {
            throw new IllegalArgumentException("该任务正在生成中，请稍候");
        }
        List<MaterialCombinationItemDTO> selected = parseSelectedItems(record.getSelectedItems());
        if (selected.isEmpty()) {
            throw new IllegalArgumentException("该记录没有可复用的搭配单品");
        }
        final String model = StringUtils.hasText(record.getModel()) ? record.getModel() : DEFAULT_MODEL;
        final List<String> referenceUrls = parseStringList(record.getReferenceUrls());
        final String prompt = buildPrompt(selected, planReferenceSlots(referenceUrls, selected));

        // 清空旧结果，等待重新生成
        combinationMapper.update(null, Wrappers.<MaterialCombination>lambdaUpdate()
                .eq(MaterialCombination::getId, record.getId())
                .set(MaterialCombination::getStatus, "running")
                .set(MaterialCombination::getPrompt, prompt)
                .set(MaterialCombination::getErrorMsg, "")
                .set(MaterialCombination::getTitle, null)
                .set(MaterialCombination::getImageUrl, null)
                .set(MaterialCombination::getOriginUrl, null)
                .set(MaterialCombination::getExtra, null)
                .set(MaterialCombination::getCostMs, null)
                .set(MaterialCombination::getConfirmed, 0)
                .set(MaterialCombination::getAssetId, null));

        final Long recordId = record.getId();
        final String currentBatchId = record.getBatchId();
        try {
            materialAiExecutor.execute(
                    () -> runGenerate(recordId, currentBatchId, referenceUrls, selected, model));
        } catch (Exception e) {
            log.error("组合服装重新生成任务提交失败: {}", e.getMessage());
            updateFailed(recordId, "系统繁忙，请稍后重试");
        }
        return currentBatchId;
    }

    // ==================================================================
    // 4. 查询
    // ==================================================================

    /**
     * 查询批次状态。
     *
     * @param batchId 批次ID
     * @return 批次状态，不存在时返回 null
     */
    public MaterialCombinationStatusVO getStatus(String batchId) {
        if (!StringUtils.hasText(batchId)) {
            return null;
        }
        MaterialCombination record = combinationMapper.selectOne(Wrappers.<MaterialCombination>lambdaQuery()
                .eq(MaterialCombination::getBatchId, batchId.trim())
                .last("limit 1"));
        return record == null ? null : toVO(record);
    }

    /**
     * 分页查询组合服装生成记录。
     *
     * @param page 页码（从1开始）
     * @param size 每页条数
     * @return 分页结果
     */
    public PageResponse<MaterialCombinationStatusVO> page(int page, int size) {
        int current = Math.max(page, 1);
        int pageSize = Math.min(Math.max(size, 1), 100);
        IPage<MaterialCombination> result = combinationMapper.selectPage(new Page<>(current, pageSize),
                Wrappers.<MaterialCombination>lambdaQuery().orderByDesc(MaterialCombination::getId));
        return PageResponse.of(result, (int) result.getCurrent(), this::toVO);
    }

    /**
     * 删除一条组合服装记录（逻辑删除）。
     * <p>
     * 已确认入库的素材不受影响，仍可在服装素材库中管理。
     *
     * @param id 记录ID
     */
    public void remove(Long id) {
        if (id == null) {
            return;
        }
        combinationMapper.deleteById(id);
    }

    // ==================================================================
    // 5. 内部工具
    // ==================================================================

    /**
     * 按批次ID取记录，不存在则抛业务异常。
     */
    private MaterialCombination requireByBatchId(String batchId) {
        if (!StringUtils.hasText(batchId)) {
            throw new IllegalArgumentException("批次ID不能为空");
        }
        MaterialCombination record = combinationMapper.selectOne(Wrappers.<MaterialCombination>lambdaQuery()
                .eq(MaterialCombination::getBatchId, batchId.trim())
                .last("limit 1"));
        if (record == null) {
            throw new IllegalArgumentException("生成任务不存在或已过期");
        }
        return record;
    }

    /**
     * 实体 -> VO
     */
    private MaterialCombinationStatusVO toVO(MaterialCombination record) {
        MaterialCombinationStatusVO vo = new MaterialCombinationStatusVO();
        vo.setId(record.getId());
        vo.setBatchId(record.getBatchId());
        vo.setStatus(record.getStatus());
        vo.setReferenceUrls(parseStringList(record.getReferenceUrls()));
        vo.setImages(parseImages(record.getImageItems()));
        vo.setSelectedItems(parseSelectedItemVOs(record.getSelectedItems()));
        vo.setPrompt(record.getPrompt());
        vo.setModel(record.getModel());
        vo.setSize(record.getSize());
        vo.setRatio(record.getRatio());
        vo.setTitle(record.getTitle());
        vo.setImageUrl(record.getImageUrl());
        vo.setOriginUrl(record.getOriginUrl());
        vo.setExtra(record.getExtra());
        vo.setError(record.getErrorMsg());
        vo.setAssetId(record.getAssetId());
        vo.setConfirmed(record.getConfirmed() != null && record.getConfirmed() == 1);
        vo.setCostMs(record.getCostMs());
        vo.setCreateTime(record.getCreateTime());
        return vo;
    }

    /**
     * 解析字符串数组 JSON。
     */
    private List<String> parseStringList(String json) {
        List<String> result = new ArrayList<>();
        if (!StringUtils.hasText(json)) {
            return result;
        }
        try {
            JSONArray array = JSON.parseArray(json);
            if (array == null) {
                return result;
            }
            for (int i = 0; i < array.size(); i++) {
                String value = array.getString(i);
                if (StringUtils.hasText(value)) {
                    result.add(value);
                }
            }
        } catch (Exception e) {
            log.warn("组合服装参考图列表解析失败: {}", json);
        }
        return result;
    }

    /**
     * 解析搭配单品 JSON。
     */
    private List<MaterialCombinationItemDTO> parseSelectedItems(String json) {
        List<MaterialCombinationItemDTO> result = new ArrayList<>();
        if (!StringUtils.hasText(json)) {
            return result;
        }
        try {
            JSONArray array = JSON.parseArray(json);
            if (array == null) {
                return result;
            }
            for (int i = 0; i < array.size(); i++) {
                JSONObject obj = array.getJSONObject(i);
                if (obj == null) {
                    continue;
                }
                MaterialCombinationItemDTO item = new MaterialCombinationItemDTO();
                item.setName(obj.getString("name"));
                item.setColor(obj.getString("color"));
                item.setMaterial(obj.getString("material"));
                item.setStyle(obj.getString("style"));
                item.setSourceUrl(obj.getString("sourceUrl"));
                if (StringUtils.hasText(item.getName())) {
                    result.add(item);
                }
            }
        } catch (Exception e) {
            log.warn("组合服装搭配单品解析失败: {}", json);
        }
        return result;
    }

    /**
     * 解析搭配单品 JSON（VO 形式，用于返回前端展示）。
     */
    private List<MaterialCombinationItemVO> parseSelectedItemVOs(String json) {
        List<MaterialCombinationItemVO> result = new ArrayList<>();
        for (MaterialCombinationItemDTO item : parseSelectedItems(json)) {
            MaterialCombinationItemVO vo = new MaterialCombinationItemVO();
            vo.setName(item.getName());
            vo.setColor(item.getColor());
            vo.setPattern(item.getPattern());
            vo.setMaterial(item.getMaterial());
            vo.setStyle(item.getStyle());
            vo.setSourceUrl(item.getSourceUrl());
            result.add(vo);
        }
        return result;
    }

    /**
     * 解析每张参考图的解析结果 JSON。
     */
    private List<MaterialCombinationImageVO> parseImages(String json) {
        List<MaterialCombinationImageVO> result = new ArrayList<>();
        if (!StringUtils.hasText(json)) {
            return result;
        }
        try {
            JSONArray array = JSON.parseArray(json);
            if (array == null) {
                return result;
            }
            for (int i = 0; i < array.size(); i++) {
                JSONObject obj = array.getJSONObject(i);
                if (obj == null) {
                    continue;
                }
                MaterialCombinationImageVO vo = new MaterialCombinationImageVO();
                vo.setUrl(obj.getString("url"));
                List<MaterialCombinationItemVO> items = new ArrayList<>();
                JSONArray itemArray = obj.getJSONArray("items");
                if (itemArray != null) {
                    for (int j = 0; j < itemArray.size(); j++) {
                        JSONObject itemObj = itemArray.getJSONObject(j);
                        if (itemObj == null) {
                            continue;
                        }
                        MaterialCombinationItemVO item = new MaterialCombinationItemVO();
                        item.setName(itemObj.getString("name"));
                        item.setColor(itemObj.getString("color"));
                        item.setMaterial(itemObj.getString("material"));
                        item.setStyle(itemObj.getString("style"));
                        item.setSourceUrl(itemObj.getString("sourceUrl"));
                        if (StringUtils.hasText(item.getName())) {
                            items.add(item);
                        }
                    }
                }
                vo.setItems(items);
                result.add(vo);
            }
        } catch (Exception e) {
            log.warn("组合服装解析结果解析失败: {}", json);
        }
        return result;
    }

    /**
     * 规范化参考图地址列表。
     */
    private List<String> normalizeUrls(List<String> urls) {
        List<String> result = new ArrayList<>();
        if (urls == null) {
            return result;
        }
        Set<String> seen = new LinkedHashSet<>();
        for (String url : urls) {
            if (!StringUtils.hasText(url)) {
                continue;
            }
            String value = url.trim();
            if (seen.add(value)) {
                result.add(value);
            }
        }
        return result;
    }

    /**
     * 规范化用户勾选的搭配单品。
     */
    private List<MaterialCombinationItemDTO> normalizeSelectedItems(List<MaterialCombinationItemDTO> items) {
        List<MaterialCombinationItemDTO> result = new ArrayList<>();
        if (items == null) {
            return result;
        }
        Set<String> seen = new LinkedHashSet<>();
        for (MaterialCombinationItemDTO item : items) {
            if (item == null || !StringUtils.hasText(item.getName())) {
                continue;
            }
            String key = item.getName().trim() + "|" + (item.getColor() == null ? "" : item.getColor().trim());
            if (!seen.add(key)) {
                continue;
            }
            MaterialCombinationItemDTO copy = new MaterialCombinationItemDTO();
            copy.setName(item.getName().trim());
            copy.setColor(trimToNull(item.getColor()));
            copy.setMaterial(trimToNull(item.getMaterial()));
            copy.setStyle(trimToNull(item.getStyle()));
            copy.setSourceUrl(trimToNull(item.getSourceUrl()));
            result.add(copy);
            if (result.size() >= 20) {
                break;
            }
        }
        return result;
    }

    /**
     * 确保「自定义」小类存在（已存在则复用，不重复创建）。
     */
    private void ensureCustomCategory() {
        if (hasCustomCategory()) {
            return;
        }
        synchronized (CATEGORY_LOCK) {
            if (hasCustomCategory()) {
                return;
            }
            MaterialCategory category = new MaterialCategory();
            category.setGroupType(GROUP_TYPE);
            category.setLibraryType(LIBRARY_TYPE);
            category.setCategoryCode(CUSTOM_CATEGORY_CODE);
            category.setCategoryName(CUSTOM_CATEGORY_NAME);
            category.setCategoryNameOrigin("Custom");
            category.setSortOrder(999);
            category.setStatus(1);
            try {
                materialLibraryService.saveCategory(category);
                log.info("已创建自定义分类: libraryType={}", LIBRARY_TYPE);
            } catch (Exception e) {
                log.warn("创建自定义分类失败（可能已存在）: {}", e.getMessage());
            }
        }
    }

    private boolean hasCustomCategory() {
        List<MaterialCategoryVO> categories = materialLibraryService.listCategories(GROUP_TYPE, LIBRARY_TYPE, true);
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
     * 截断超长文本。
     */
    private static String truncate(String text, int max) {
        if (text == null) {
            return null;
        }
        return text.length() > max ? text.substring(0, max) : text;
    }

    /**
     * 去空白，空串转 null。
     */
    private static String trimToNull(String text) {
        if (text == null) {
            return null;
        }
        String value = text.trim();
        return value.isEmpty() ? null : value;
    }

    /**
     * 参考图槽位：记录一张参考图在图像接口请求中的位置与它在用户上传顺序中的序号。
     */
    private static final class ReferenceSlot {

        /**
         * 提交给图像接口时的参考图编号（1 起），与提示词里的「参考图N」一致
         */
        private final int position;

        /**
         * 用户上传顺序（1 起）
         */
        private final int uploadIndex;

        /**
         * 参考图地址
         */
        private final String url;

        /**
         * 下载后的文件（规划阶段为 null）
         */
        private final MultipartFile file;

        ReferenceSlot(int position, int uploadIndex, String url, MultipartFile file) {
            this.position = position;
            this.uploadIndex = uploadIndex;
            this.url = url;
            this.file = file;
        }

        int getPosition() {
            return position;
        }

        int getUploadIndex() {
            return uploadIndex;
        }

        String getUrl() {
            return url;
        }

        MultipartFile getFile() {
            return file;
        }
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