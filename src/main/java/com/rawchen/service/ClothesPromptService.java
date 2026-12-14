package com.rawchen.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rawchen.entity.MaterialAsset;
import com.rawchen.vo.MaterialSceneVO;
import com.rawchen.vo.MaterialStyleVO;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 换装提示词拼接服务
 * <p>
 * 负责：换装画面风格 + 地点背景定义（供前端两个下拉框使用）+ 三参考图（人物/服装/姿态）提示词模板拼接。
 * 提示词模板形如：
 * <pre>
 * 请根据提供的 3 张参考图，生成一张完整的真实人物照片：
 * • 人物：图1中的人物，保持其脸型、五官、发型（中长发）和发色一致。……
 * • 服装：让人物穿上图2中展示的整套服装和配饰（参考名称：……），每件单品的颜色、款式、面料与配饰都以图2为准，名称仅作辅助说明。
 * • 姿势：按照图3中人体模型的动作和镜头角度摆姿势（站立・单手抚后脑，正面）；
 * • 景别：人物在镜头中的大小与取景范围必须与图3一致，为全身——……；
 * • 风格：写实商业摄影级质感，85mm 人像镜头，……
 * • 背景：干净纯白无缝影棚背景，……
 * 画面中没有任何文字、标志或水印。
 * </pre>
 * <p>
 * 「画面风格」与「地点背景」相互独立：风格只描述画风/质感，背景只描述拍摄地点。
 * <p>
 * 「景别」（人物在镜头中的大小 / 取景范围）跟随姿态参考图（图3），
 * 依次从姿态素材的 extra.shotScale → 分类名 → 标题 中解析，解析不到时兜底为「全身」。
 * <p>
 * 当风格选择「无预设（跟随参考图）」时，不追加「• 风格：」段落，整体画风完全跟随参考图；
 * 当背景选择「跟随参考图」时，不追加「• 背景：」段落。
 */
@Slf4j
@Service
public class ClothesPromptService {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    /**
     * 姿态素材 extra 中可能存放「景别」的字段名（按顺序查找）
     */
    private static final String[] EXTRA_SHOT_SCALE_KEYS = {"shotScale", "shot_scale", "framing", "景别"};

    /**
     * 风格定义（有序，前端按此顺序展示下拉框，第一项为「无预设（跟随参考图）」）
     */
    private static final List<MaterialStyleVO> STYLES = buildStyles();

    /**
     * 地点背景定义（有序，前端按此顺序展示下拉框，第一项为「跟随参考图」）
     */
    private static final List<MaterialSceneVO> SCENES = buildScenes();

    /**
     * 默认风格
     */
    public static final String DEFAULT_STYLE_CODE = "realistic_portrait";

    /**
     * 无预设（跟随参考图）编码：不追加风格描述，画风跟随参考图
     */
    public static final String NO_STYLE_CODE = "none";

    /**
     * 默认地点背景：客厅
     */
    public static final String DEFAULT_SCENE_CODE = "living_room";

    /**
     * 跟随参考图背景编码：不追加背景描述，背景跟随参考图
     */
    public static final String NO_SCENE_CODE = "none";

    /**
     * 获取全部风格
     */
    public List<MaterialStyleVO> listStyles() {
        List<MaterialStyleVO> result = new ArrayList<>(STYLES.size());
        for (MaterialStyleVO style : STYLES) {
            MaterialStyleVO copy = new MaterialStyleVO();
            copy.setCode(style.getCode());
            copy.setName(style.getName());
            copy.setStylePrompt(style.getStylePrompt());
            copy.setRealistic(style.getRealistic());
            result.add(copy);
        }
        return result;
    }

    /**
     * 根据编码获取风格，未知编码回退到默认风格（写实人像写真）
     */
    public MaterialStyleVO getStyle(String code) {
        if (StringUtils.hasText(code)) {
            for (MaterialStyleVO style : STYLES) {
                if (style.getCode().equals(code)) {
                    return style;
                }
            }
        }
        for (MaterialStyleVO style : STYLES) {
            if (DEFAULT_STYLE_CODE.equals(style.getCode())) {
                return style;
            }
        }
        return STYLES.get(0);
    }

    /**
     * 获取全部地点背景
     */
    public List<MaterialSceneVO> listScenes() {
        List<MaterialSceneVO> result = new ArrayList<>(SCENES.size());
        for (MaterialSceneVO scene : SCENES) {
            MaterialSceneVO copy = new MaterialSceneVO();
            copy.setCode(scene.getCode());
            copy.setName(scene.getName());
            copy.setScenePrompt(scene.getScenePrompt());
            result.add(copy);
        }
        return result;
    }

    /**
     * 根据编码获取地点背景，未知编码回退到默认背景（纯白影棚）
     */
    public MaterialSceneVO getScene(String code) {
        if (StringUtils.hasText(code)) {
            for (MaterialSceneVO scene : SCENES) {
                if (scene.getCode().equals(code)) {
                    return scene;
                }
            }
        }
        for (MaterialSceneVO scene : SCENES) {
            if (DEFAULT_SCENE_CODE.equals(scene.getCode())) {
                return scene;
            }
        }
        return SCENES.get(0);
    }

    /**
     * 拼接最终提示词（不带地点背景，背景跟随参考图）
     */
    public String buildPrompt(String styleCode, MaterialAsset person, MaterialAsset costume, MaterialAsset pose) {
        return buildPrompt(styleCode, NO_SCENE_CODE, person, costume, pose);
    }

    /**
     * 拼接最终提示词
     *
     * @param styleCode 风格编码
     * @param sceneCode 地点背景编码
     * @param person   人物素材（可为 null，表示用户自己上传的人物图）
     * @param costume  服装素材（可为 null）
     * @param pose     姿态素材（可为 null）
     * @return 最终提示词
     */
    public String buildPrompt(String styleCode, String sceneCode, MaterialAsset person, MaterialAsset costume, MaterialAsset pose) {
        MaterialStyleVO style = getStyle(styleCode);
        MaterialSceneVO scene = getScene(sceneCode);
        boolean realistic = Boolean.TRUE.equals(style.getRealistic());
        // 无预设：画风完全跟随参考图，不追加风格段落
        boolean noPreset = NO_STYLE_CODE.equals(style.getCode());
        // 跟随参考图背景：不追加背景段落
        boolean noScene = NO_SCENE_CODE.equals(scene.getCode());

        StringBuilder sb = new StringBuilder();

        // ---------- 开头 ----------
        sb.append(realistic
                ? "请根据提供的 3 张参考图，生成一张完整的真实人物照片：\n"
                : "请根据提供的 3 张参考图，生成一张完整的人物图像：\n");

        // ---------- 人物 ----------
        String hair = resolveHair(person);
        sb.append("• 人物：图1中的人物，保持其脸型、五官、发型");
        if (hair != null) {
            sb.append("（").append(hair).append("）");
        }
        sb.append("和发色一致。人物的肤色必须与图一人物一致，所有裸露皮肤（包括服装镂空处露出的皮肤）")
                .append("必须与脸部肤色统一，");
        if (noPreset) {
            sb.append("统一后的肤色与质感与图1人物保持一致。\n");
        } else {
            sb.append("统一后的肤色与质感按风格要求呈现。\n");
        }

        // ---------- 服装 ----------
        sb.append("• 服装：让人物穿上图2中展示的整套服装和配饰");
        String costumeTitle = resolveCostumeTitle(costume);
        if (costumeTitle != null) {
            sb.append("（参考名称：").append(costumeTitle).append("）");
        }
        sb.append("，每件单品的颜色、款式、面料与配饰都以图2为准，名称仅作辅助说明。\n");

        // ---------- 姿势 ----------
        sb.append("• 姿势：按照图3中人体模型的动作和镜头角度摆姿势");
        String poseDesc = resolvePoseDescription(pose);
        if (poseDesc != null) {
            sb.append("（").append(poseDesc).append("）");
        }
        sb.append("；\n");

        // ---------- 景别（人物在镜头中的大小，取自姿态图） ----------
        ShotScale shotScale = resolveShotScale(pose);
        sb.append("• 景别：人物在镜头中的大小与取景范围必须与图3完全一致，为")
                .append(shotScale.getLabel())
                .append("——")
                .append(shotScale.getPrompt())
                .append("；")
                .append(shotScale.getForbidden())
                .append("；\n");

        sb.append("图3只用于确定人物的动作、姿态与取景范围（景别），不决定人物长相；");
        if (noPreset) {
            sb.append("最终画面中的人物以图1的形象为准，穿着图2的服装。\n");
        } else if (realistic) {
            sb.append("最终画面中的人物是真人，皮肤真实自然，穿着图2的服装。\n");
        } else {
            sb.append("最终画面中的人物需符合所选风格，穿着图2的服装。\n");
        }

        // ---------- 风格（无预设时不追加） ----------
        if (!noPreset && StringUtils.hasText(style.getStylePrompt())) {
            sb.append("• 风格：").append(style.getStylePrompt()).append("\n");
        }

        // ---------- 地点背景（跟随参考图时不追加） ----------
        if (!noScene && StringUtils.hasText(scene.getScenePrompt())) {
            sb.append("• 背景：").append(scene.getScenePrompt()).append("\n");
        }

        // ---------- 结尾 ----------
        sb.append("画面中没有任何文字、标志或水印。");

        return sb.toString();
    }

    /**
     * 解析人物素材的发型（分类名即发长）
     */
    private String resolveHair(MaterialAsset person) {
        if (person == null) {
            return null;
        }
        String hair = readExtra(person, "hair");
        if (StringUtils.hasText(hair)) {
            return hair;
        }
        if (StringUtils.hasText(person.getCategoryName())) {
            return person.getCategoryName();
        }
        return null;
    }

    /**
     * 解析服装素材标题
     */
    private String resolveCostumeTitle(MaterialAsset costume) {
        if (costume == null || !StringUtils.hasText(costume.getTitle())) {
            return null;
        }
        return costume.getTitle();
    }

    /**
     * 解析姿态描述：姿势类型・姿势名称，镜头角度
     */
    private String resolvePoseDescription(MaterialAsset pose) {
        if (pose == null) {
            return null;
        }
        Map<String, Object> extra = parseExtra(pose.getExtra());
        String poseType = stringValue(extra.get("poseType"));
        String poseName = StringUtils.hasText(pose.getTitle()) ? pose.getTitle() : stringValue(extra.get("poseName"));
        String angle = stringValue(extra.get("angle"));

        List<String> parts = new ArrayList<>();
        if (StringUtils.hasText(poseType) && StringUtils.hasText(poseName)) {
            parts.add(poseType + "・" + poseName);
        } else if (StringUtils.hasText(poseName)) {
            parts.add(poseName);
        } else if (StringUtils.hasText(poseType)) {
            parts.add(poseType);
        }
        if (StringUtils.hasText(angle)) {
            parts.add(angle);
        }
        if (parts.isEmpty()) {
            return null;
        }
        return String.join("，", parts);
    }

    /**
     * 解析景别（人物在镜头中的大小 / 取景范围），跟随姿态参考图（图3）。
     * <p>
     * 解析优先级：
     * <ol>
     *     <li>姿态素材 extra 中的显式字段（AI 生成的姿态素材会写入 shotScale）；</li>
     *     <li>姿态素材的分类名（如「全身·单人·标准型」「上半身·单人」）；</li>
     *     <li>姿态素材的标题；</li>
     *     <li>兜底：姿态库默认是全身人体模型图，按「全身」处理。</li>
     * </ol>
     *
     * @param pose 姿态素材（可为 null）
     * @return 景别
     */
    private ShotScale resolveShotScale(MaterialAsset pose) {
        if (pose == null) {
            return ShotScale.FULL_BODY;
        }
        // 1) 显式字段
        Map<String, Object> extra = parseExtra(pose.getExtra());
        for (String key : EXTRA_SHOT_SCALE_KEYS) {
            ShotScale scale = matchShotScale(stringValue(extra.get(key)));
            if (scale != null) {
                return scale;
            }
        }
        // 2) 分类名
        ShotScale scale = matchShotScale(pose.getCategoryName());
        if (scale != null) {
            return scale;
        }
        // 3) 标题
        scale = matchShotScale(pose.getTitle());
        if (scale != null) {
            return scale;
        }
        // 4) 兜底
        return ShotScale.FULL_BODY;
    }

    /**
     * 按关键词匹配景别
     *
     * @param text 待匹配文本（extra 字段 / 分类名 / 标题）
     * @return 匹配到的景别，未匹配返回 null
     */
    private ShotScale matchShotScale(String text) {
        if (!StringUtils.hasText(text)) {
            return null;
        }
        String t = text.trim().toLowerCase();
        if (t.contains("全身") || t.contains("full")) {
            return ShotScale.FULL_BODY;
        }
        if (t.contains("七分") || t.contains("7分") || t.contains("3/4") || t.contains("四分之三")) {
            return ShotScale.SEVEN_TENTH;
        }
        if (t.contains("半身") || t.contains("half") || t.contains("waist")) {
            return ShotScale.HALF_BODY;
        }
        if (t.contains("特写") || t.contains("近景") || t.contains("胸像") || t.contains("bust")
                || t.contains("closeup") || t.contains("close-up")) {
            return ShotScale.BUST;
        }
        return null;
    }

    /**
     * 景别（人物在镜头中的大小 / 取景范围）
     */
    private enum ShotScale {

        /**
         * 全身：头顶到脚
         */
        FULL_BODY("全身",
                "人物从头顶到双脚完整入镜，头部、躯干、大腿、小腿与双脚全部清晰出现在画面中，人物在画面中的大小与占比同图3一致",
                "禁止把人物裁成半身或特写，禁止裁掉头部、腿部或双脚"),

        /**
         * 七分身：头顶到大腿中部
         */
        SEVEN_TENTH("七分身",
                "画面从头顶取到大腿中部，头部、躯干与大腿完整入镜，人物在画面中的大小与占比同图3一致",
                "禁止出现膝盖以下的小腿与双脚，禁止裁成半身或特写"),

        /**
         * 半身：头顶到腰部
         */
        HALF_BODY("半身",
                "画面从头顶取到腰部，头部与上半身完整入镜，人物在画面中的大小与占比同图3一致",
                "禁止出现腰部以下的腿部"),

        /**
         * 胸部以上特写
         */
        BUST("胸部以上特写",
                "画面只取头部与肩部以上的胸部特写构图，人物在画面中的大小与占比同图3一致",
                "禁止出现腰部以下的腿部");

        private final String label;

        private final String prompt;

        private final String forbidden;

        ShotScale(String label, String prompt, String forbidden) {
            this.label = label;
            this.prompt = prompt;
            this.forbidden = forbidden;
        }

        String getLabel() {
            return label;
        }

        String getPrompt() {
            return prompt;
        }

        String getForbidden() {
            return forbidden;
        }
    }

    private String readExtra(MaterialAsset asset, String key) {
        Map<String, Object> extra = parseExtra(asset.getExtra());
        return stringValue(extra.get(key));
    }

    private Map<String, Object> parseExtra(String json) {
        if (!StringUtils.hasText(json)) {
            return Collections.emptyMap();
        }
        try {
            return OBJECT_MAPPER.readValue(json, new TypeReference<Map<String, Object>>() {
            });
        } catch (Exception e) {
            log.warn("解析素材扩展信息失败: {}", e.getMessage());
            return new HashMap<>();
        }
    }

    private String stringValue(Object value) {
        if (value == null) {
            return null;
        }
        String text = String.valueOf(value);
        return StringUtils.hasText(text) ? text : null;
    }

    private static List<MaterialStyleVO> buildStyles() {
        List<MaterialStyleVO> styles = new ArrayList<>();

        // 第一项：无预设（跟随参考图），不追加风格描述
        styles.add(style(NO_STYLE_CODE, "无预设（跟随参考图）", false, ""));

        styles.add(style("realistic_portrait", "写实人像写真", true,
                "写实商业摄影级质感，85mm 人像镜头，自然柔和光影，真实肌肤纹理与织物细节，8k 高清画质。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("magazine", "日韩杂志画报", true,
                "日韩时尚穿搭杂志画报风格，高级色调与杂志级调色，突出人物颜值与服装剪裁。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("film_retro", "复古胶片写真", true,
                "35mm 富士胶片摄影质感，轻微胶片颗粒，柔和复古暖调，自然街拍光影与电影呼吸感。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("game_2_5d", "2.5D 游戏原画立绘", false,
                "2.5D 半写实高精度游戏角色原画，唯美厚涂光影，精致五官与华丽布料金属质感。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("anime_jp", "日系二次元插画", false,
                "日系精致二次元插画风格，细腻赛璐璐与厚涂光影过渡，动漫角色立绘质感，色彩通透干净。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("shinkai_movie", "新海诚感动画电影", false,
                "动画电影级画面质感，清澈高饱和光影，细腻体积光与发丝高光，干净唯美的动漫色彩。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("manga_mono", "日式黑白漫画网点", false,
                "日本黑白漫画原稿风格，利落精准的G笔线稿，细腻漫画网点纸阴影与层次对比。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("game_3d", "3D 次世代角色渲染", false,
                "Unreal Engine 5 / Octane Render 次世代 3D 角色渲染，细腻次表面散射肌肤材质，电影级布光。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("figure_3d", "3D 潮玩手办质感", false,
                "高品质 PVC 涂装完成品手办质感，柔和柔光箱布光，精致材质高光与微距景深。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("cyberpunk", "赛博朋克霓虹", false,
                "赛博朋克科幻视觉风格，霓虹冷暖双色轮廓光，未来感材质反光与电影级氛围。 人物比例协调，手部与五官自然，光影统一。"));
        styles.add(style("character_sheet", "角色设定集立绘", false,
                "标准角色设定集全身立绘构图，均匀漫反射布光，清晰展示全身服装结构与配饰细节。 人物比例协调，手部与五官自然，光影统一。"));

        return styles;
    }

    /**
     * 构建地点背景定义（有序，前端按此顺序展示下拉框，第一项为「跟随参考图」）
     */
    private static List<MaterialSceneVO> buildScenes() {
        List<MaterialSceneVO> scenes = new ArrayList<>();

        // 第一项：跟随参考图，不追加背景描述
        scenes.add(scene(NO_SCENE_CODE, "跟随参考图", ""));

        scenes.add(scene("studio", "纯白影棚",
                "干净纯白无缝影棚背景，柔和均匀的漫射布光，背景无任何杂物，完整突出服装剪裁与面料细节。"));
        scenes.add(scene("studio_gray", "高级灰影棚",
                "高级浅灰无缝影棚背景，自上而下的柔和渐变光影，极简高级质感，无杂物干扰。"));
        scenes.add(scene("bedroom", "卧室",
                "温馨现代卧室背景，柔和的窗边自然光，浅色床品与木质家具在浅景深中虚化，生活气息自然。"));
        scenes.add(scene("living_room", "客厅",
                "明亮通透的现代客厅，落地窗洒入自然光，浅色沙发与绿植在浅景深中虚化。"));
        scenes.add(scene("cafe", "咖啡馆",
                "温馨咖啡馆内景，暖黄吊灯与木质桌面，咖啡杯与绿植虚化为背景，午后慵懒氛围。"));
        scenes.add(scene("flower_shop", "花店",
                "精致花店场景，四周陈列各色鲜花与绿植，柔和暖调光线，花瓣与枝叶质感清晰。"));
        scenes.add(scene("flower_field", "花田",
                "大片盛开的花田背景，微风拂动的起伏花浪，柔和自然光与浅景深，人物清晰突出。"));
        scenes.add(scene("lakeside", "湖畔",
                "宁静湖畔景色，湖面波光与远山在浅景深中虚化，金色夕阳侧逆光勾勒人物轮廓。"));
        scenes.add(scene("forest", "森林",
                "阳光穿过林间形成斑驳光影，绿色植被前后虚化，空气清新通透的自然氛围。"));
        scenes.add(scene("street", "城市街道",
                "现代城市街道背景，午后阳光洒落，浅色建筑与街景在浅景深中虚化，真实自然的生活感。"));
        scenes.add(scene("neon_street", "雨夜霓虹街道",
                "雨后夜晚的街道，霓虹招牌在湿润地面反射出斑斓光影，冷暖对比强烈的电影感氛围。"));
        scenes.add(scene("beach", "海边沙滩",
                "海边沙滩背景，海浪与远处地平线在浅景深中虚化，柔和通透的海边日光与清爽色调。"));
        scenes.add(scene("park", "城市公园",
                "绿树成荫的公园小径，柔和日光穿过树叶形成光斑，空气清新通透。"));
        scenes.add(scene("bookstore", "书店",
                "安静温馨的书店内景，暖色书架与阅读灯，柔和光影，书页与木质细节质感真实。"));
        scenes.add(scene("hotel_lobby", "酒店大堂",
                "高级酒店大堂背景，通透落地窗自然光，米色石材与金属线条，优雅克制的空间层次。"));

        return scenes;
    }

    private static MaterialSceneVO scene(String code, String name, String scenePrompt) {
        MaterialSceneVO vo = new MaterialSceneVO();
        vo.setCode(code);
        vo.setName(name);
        vo.setScenePrompt(scenePrompt);
        return vo;
    }

    private static MaterialStyleVO style(String code, String name, boolean realistic, String stylePrompt) {
        MaterialStyleVO vo = new MaterialStyleVO();
        vo.setCode(code);
        vo.setName(name);
        vo.setRealistic(realistic);
        vo.setStylePrompt(stylePrompt);
        return vo;
    }
}
