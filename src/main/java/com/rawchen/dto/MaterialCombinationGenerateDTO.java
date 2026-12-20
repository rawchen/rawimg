package com.rawchen.dto;

import lombok.Data;

import java.util.List;

/**
 * 组合服装 - 生成请求
 * <p>
 * 提交用户自由搭配后的单品列表，由后端拼装提示词并调用 gpt-image 生成
 * 「模特隐身悬浮服装」素材（2:3 · 1024x1536）。
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationGenerateDTO {

    /**
     * 本次使用的参考图URL列表
     */
    private List<String> referenceUrls;

    /**
     * 每张参考图的解析结果（留档用，可为空）
     */
    private List<MaterialCombinationImageDTO> images;

    /**
     * 用户最终搭配的服装单品
     */
    private List<MaterialCombinationItemDTO> selectedItems;

    /**
     * 图像模型，默认 gpt-image-2
     */
    private String model;
}
