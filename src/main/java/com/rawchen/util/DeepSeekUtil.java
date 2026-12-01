package com.rawchen.util;

import cn.hutool.http.HttpRequest;
import cn.hutool.http.HttpResponse;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * DeepSeek 文本/多模态大模型调用工具类。
 * <p>
 * 用途：素材库 AI 生成流程中，把 gpt-image-2 生成的图片交给大模型解析出
 * 「发型 / 服装 / 姿态」等标签，写入素材标题与扩展信息。
 * <p>
 * 兼容 OpenAI 风格的 {@code POST {base-url}/chat/completions} 协议，
 * 支持纯文本对话与带图片的图文对话两种形态。
 *
 * @author RawChen
 */
@Slf4j
@Component
public class DeepSeekUtil {

    @Value("${deepseek.api-key:}")
    private String apiKey;

    @Value("${deepseek.base-url:https://api.deepseek.com}")
    private String baseUrl;

    @Value("${deepseek.chat-model:deepseek-v4-flash}")
    private String chatModel;

    @Value("${deepseek.reasoner-model:deepseek-v4-pro}")
    private String reasonerModel;

    /**
     * 是否配置了可用的 API Key。
     */
    public boolean isEnabled() {
        return apiKey != null && !apiKey.trim().isEmpty();
    }

    /**
     * 纯文本对话。
     *
     * @param systemPrompt 系统提示词（可为空）
     * @param userPrompt   用户提示词
     * @return 模型返回的文本内容
     */
    public String chat(String systemPrompt, String userPrompt) {
        JSONArray messages = new JSONArray();
        if (systemPrompt != null && !systemPrompt.trim().isEmpty()) {
            messages.add(textMessage("system", systemPrompt));
        }
        messages.add(textMessage("user", userPrompt == null ? "" : userPrompt));
        return execute(buildBody(messages), "文本对话");
    }

    /**
     * 图文对话（图片以 base64 data URI 形式传入）。
     * <p>
     * 用于图片所在 bucket 私有、外部服务无法通过 URL 拉取的场景。
     *
     * @param systemPrompt 系统提示词（可为空）
     * @param userPrompt   用户提示词
     * @param imageBytes   图片原始字节
     * @param contentType  图片 MIME 类型
     * @return 模型返回的文本内容
     */
    public String chatWithImageBase64(String systemPrompt, String userPrompt, byte[] imageBytes, String contentType) {
        if (imageBytes == null || imageBytes.length == 0) {
            throw new IllegalArgumentException("图片内容为空");
        }
        String mime = (contentType == null || contentType.trim().isEmpty()) ? "image/png" : contentType;
        String base64 = Base64.getEncoder().encodeToString(imageBytes);
        String dataUri = "data:" + mime + ";base64," + base64;

        JSONArray content = new JSONArray();
        content.add(textPart(userPrompt == null ? "" : userPrompt));

        JSONObject imagePart = new JSONObject();
        imagePart.put("type", "image_url");
        JSONObject imageUrlObj = new JSONObject();
        imageUrlObj.put("url", dataUri);
        imagePart.put("image_url", imageUrlObj);
        content.add(imagePart);

        JSONArray messages = new JSONArray();
        if (systemPrompt != null && !systemPrompt.trim().isEmpty()) {
            messages.add(textMessage("system", systemPrompt));
        }
        messages.add(imageMessage(content));
        return execute(buildBody(messages), "图文对话(base64)");
    }

    /**
     * 纯文本对话（推理模型）。
     *
     * @param systemPrompt 系统提示词（可为空）
     * @param userPrompt   用户提示词
     * @return 模型返回的文本内容
     */
    public String chatReasoner(String systemPrompt, String userPrompt) {
        JSONArray messages = new JSONArray();
        if (systemPrompt != null && !systemPrompt.trim().isEmpty()) {
            messages.add(textMessage("system", systemPrompt));
        }
        messages.add(textMessage("user", userPrompt == null ? "" : userPrompt));
        JSONObject body = buildBody(messages);
        body.put("model", reasonerModel);
        return execute(body, "文本对话(推理模型)");
    }

    /**
     * 构建纯文本消息。
     */
    private JSONObject textMessage(String role, String content) {
        JSONObject message = new JSONObject();
        message.put("role", role);
        message.put("content", content);
        return message;
    }

    /**
     * 构建多模态消息。
     */
    private JSONObject imageMessage(JSONArray content) {
        JSONObject message = new JSONObject();
        message.put("role", "user");
        message.put("content", content);
        return message;
    }

    /**
     * 构建文本片段。
     */
    private JSONObject textPart(String text) {
        JSONObject part = new JSONObject();
        part.put("type", "text");
        part.put("text", text);
        return part;
    }

    /**
     * 构建请求体。
     */
    private JSONObject buildBody(JSONArray messages) {
        JSONObject body = new JSONObject();
        body.put("model", chatModel);
        body.put("messages", messages);
        body.put("stream", false);
        body.put("temperature", 0.3);
        body.put("max_tokens", 800);

        JSONObject thinking = new JSONObject();
        thinking.put("type", "disabled");
        body.put("thinking", thinking);
        return body;
    }

    /**
     * 执行请求并解析返回内容。
     */
    private String execute(JSONObject body, String scene) {
        if (!isEnabled()) {
            throw new RuntimeException("DeepSeek API Key 未配置");
        }
        String url = baseUrl + "/chat/completions";
        String jsonBody = body.toJSONString();
        log.info("DeepSeek {} 请求: {}", scene, preview(jsonBody));

        HttpResponse response = null;
        try {
            HttpRequest request = HttpRequest.post(url)
                    .header("Authorization", "Bearer " + apiKey)
                    .header("Content-Type", "application/json")
                    .body(jsonBody)
                    .timeout(180000);
            response = request.execute();

            int status = response.getStatus();
            String responseText = response.body();
            if (status != 200) {
                log.error("DeepSeek {} 失败: status={}, body={}", scene, status, responseText);
                throw new RuntimeException("DeepSeek 调用失败: " + status + " " + truncate(responseText));
            }

            String content = parseContent(responseText);
            log.info("DeepSeek {} 响应: {}", scene, content);
            return content;
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            log.error("DeepSeek {} 请求异常", scene, e);
            throw new RuntimeException("DeepSeek 调用失败: " + e.getMessage());
        } finally {
            if (response != null) {
                response.close();
            }
        }
    }

    /**
     * 解析 chat/completions 响应中的 message.content。
     * <p>
     * content 既可能是字符串，也可能是多模态片段数组，这里两种都兼容。
     */
    @SuppressWarnings("unchecked")
    private String parseContent(String responseText) {
        try {
            JSONObject responseJson = JSONObject.parseObject(responseText);
            JSONArray choices = responseJson.getJSONArray("choices");
            if (choices == null || choices.isEmpty()) {
                throw new RuntimeException("DeepSeek 响应格式错误: 无 choices");
            }
            JSONObject choice = choices.getJSONObject(0);
            JSONObject message = choice.getJSONObject("message");
            if (message == null) {
                throw new RuntimeException("DeepSeek 响应格式错误: 无 message");
            }
            Object content = message.get("content");
            if (content == null) {
                throw new RuntimeException("DeepSeek 响应格式错误: content 为空");
            }
            if (content instanceof String) {
                return (String) content;
            }
            if (content instanceof JSONArray) {
                StringBuilder sb = new StringBuilder();
                for (Object item : (JSONArray) content) {
                    if (item instanceof JSONObject) {
                        String text = ((JSONObject) item).getString("text");
                        if (text != null) {
                            sb.append(text);
                        }
                    }
                }
                return sb.toString();
            }
            return String.valueOf(content);
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            log.error("DeepSeek 响应解析失败: {}", responseText);
            throw new RuntimeException("DeepSeek 响应解析失败: " + e.getMessage());
        }
    }

    /**
     * 预览请求体：base64 图片数据体积大，打印前先做占位，避免日志被撑爆。
     */
    private String preview(String jsonBody) {
        String masked = jsonBody.replaceAll("base64,[A-Za-z0-9+/=]+", "base64,<省略>");
        return masked.length() > 2000 ? masked.substring(0, 2000) + "..." : masked;
    }

    /**
     * 截断过长的错误文本。
     */
    private String truncate(String text) {
        if (text == null) {
            return "";
        }
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length <= 500) {
            return text;
        }
        return new String(bytes, 0, 500, StandardCharsets.UTF_8) + "...";
    }
}
