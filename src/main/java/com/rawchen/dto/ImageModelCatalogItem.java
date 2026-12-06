package com.rawchen.dto;

import lombok.Data;

import java.util.List;

/**
 * 图像模型目录项（一个可选模型及其各分辨率档位配置）
 */
@Data
public class ImageModelCatalogItem {

    /**
     * 基础模型代码（如 gpt-image-2.6-flare）
     */
    private String modelCode;

    /**
     * 模型名称（展示用）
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
     * 各分辨率档位（1K / 2K / 4K）的配置
     */
    private List<ImageModelOption> options;
}
