package com.rawchen.dto;

import lombok.Data;

import java.math.BigDecimal;

/**
 * 图像模型选项（某个模型 + 某个分辨率档位的完整配置）
 * <p>
 * 该对象由数据库中的 model_price 表实时推导，字段含义：
 * <ul>
 *   <li>{@code modelCode} 基础模型代码（不含分辨率后缀），前台展示与切换用</li>
 *   <li>{@code priceModelCode} 实际用于查价/扣费的模型代码（可能带 -2k/-4k 后缀）</li>
 *   <li>{@code apiModel} 实际请求上游中转站的模型名</li>
 *   <li>{@code keyType} 使用的密钥通道：api-key / api-key-hr</li>
 * </ul>
 */
@Data
public class ImageModelOption {

    /**
     * 基础模型代码（如 gpt-image-2.6-flare）
     */
    private String modelCode;

    /**
     * 模型名称（展示用，如 GPT Image 2.6 Flare）
     */
    private String modelName;

    /**
     * 提供商（OpenAI / Google）
     */
    private String provider;

    /**
     * 模型家族：gpt（OpenAI）/ nano（Google）
     */
    private String family;

    /**
     * 分辨率档位：1K / 2K / 4K
     */
    private String resolution;

    /**
     * 单次调用价格（元）
     */
    private BigDecimal price;

    /**
     * 实际计费使用的模型代码
     */
    private String priceModelCode;

    /**
     * 实际调用上游的模型名
     */
    private String apiModel;

    /**
     * 使用的密钥通道：api-key / api-key-hr
     */
    private String keyType;

    /**
     * 是否已配置价格（价格 > 0）
     */
    private Boolean configured;
}
