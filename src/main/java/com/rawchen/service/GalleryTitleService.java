package com.rawchen.service;

import com.rawchen.util.DeepSeekUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * 图集标题生成服务。
 * <p>
 * 发布图集时若用户未填写标题，则调用 DeepSeek 根据创作提示词概括一个简洁的中文标题，
 * 避免标题直接照抄提示词。调用失败或未配置 API Key 时返回 {@code null}，
 * 由调用方降级为提示词摘要。
 *
 * @author RawChen
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class GalleryTitleService {

    /**
     * 标题最大长度（超过则截断）
     */
    private static final int MAX_TITLE_LENGTH = 30;

    /**
     * 标题生成提示词（系统）
     */
    private static final String TITLE_SYSTEM_PROMPT =
            "你是 AI 图片社区的图集标题助手。请根据用户给出的图像生成提示词，概括出一个简洁、有画面感的中文标题。\n"
                    + "只输出标题本身，不要输出引号、书名号、编号、解释或任何多余文字。\n"
                    + "要求：\n"
                    + "1. 长度 6~18 个汉字，最多 24 个字符，简洁凝练；\n"
                    + "2. 提炼「主体 + 场景/氛围 + 风格」的关键信息，可以重新组织措辞，不要照抄提示词原句；\n"
                    + "3. 全部使用简体中文，不要出现英文、模型名或比例参数；\n"
                    + "4. 不要出现「AI 创作」「AI生成」等字样。";

    private final DeepSeekUtil deepSeekUtil;

    /**
     * 生成图集标题。
     *
     * @param prompt 创作提示词
     * @param model  生成模型（仅作参考，不会出现在标题里）
     * @param ratio  画面比例（仅作参考，不会出现在标题里）
     * @return 标题；生成失败或不可用时返回 {@code null}
     */
    public String generate(String prompt, String model, String ratio) {
        if (!deepSeekUtil.isEnabled() || !StringUtils.hasText(prompt)) {
            return null;
        }
        try {
            String content = deepSeekUtil.chat(TITLE_SYSTEM_PROMPT, buildUserPrompt(prompt, model, ratio));
            String title = sanitizeTitle(content);
            if (StringUtils.hasText(title)) {
                log.info("DeepSeek 生成图集标题成功: {}", title);
                return title;
            }
            log.warn("DeepSeek 返回的图集标题无效: {}", content);
        } catch (Exception e) {
            log.warn("DeepSeek 生成图集标题失败: {}", e.getMessage());
        }
        return null;
    }

    /**
     * 构建用户提示词。
     */
    private String buildUserPrompt(String prompt, String model, String ratio) {
        StringBuilder sb = new StringBuilder("请为下面这组 AI 生成图片起一个中文标题。\n");
        if (StringUtils.hasText(model)) {
            sb.append("生成模型：").append(model.trim()).append("\n");
        }
        if (StringUtils.hasText(ratio)) {
            sb.append("画面比例：").append(ratio.trim()).append("\n");
        }
        sb.append("创作提示词：").append(prompt.trim());
        return sb.toString();
    }

    /**
     * 清洗模型返回的标题：去代码块、去多余引号与前后缀、截断长度。
     */
    private String sanitizeTitle(String content) {
        if (!StringUtils.hasText(content)) {
            return null;
        }
        String text = content.trim();
        if (text.startsWith("```")) {
            text = text.replaceFirst("^```[a-zA-Z]*\\s*", "").replace("```", "").trim();
        }
        // 只取第一行非空内容
        for (String line : text.split("\\r?\\n")) {
            if (StringUtils.hasText(line)) {
                text = line.trim();
                break;
            }
        }
        // 去掉「标题：」这类前缀
        text = text.replaceFirst("^(标题|题目|Title)\\s*[:：]\\s*", "");
        // 去掉包裹引号与书名号
        text = text.replaceAll("^[\"'“”‘’「」『』《》【】\\[\\(]+", "")
                .replaceAll("[\"'“”‘’「」『』《》【】\\]\\)]+$", "");
        // 去掉首尾空白与结尾标点
        text = text.replaceAll("\\s{2,}", " ").trim();
        text = text.replaceAll("[。！？!?，,、；;：:]+$", "");
        text = text.trim();
        if (!StringUtils.hasText(text)) {
            return null;
        }
        if (text.length() > MAX_TITLE_LENGTH) {
            text = text.substring(0, MAX_TITLE_LENGTH).trim();
        }
        return text;
    }
}
