package com.rawchen.dto;

import lombok.Data;

/**
 * 组合服装 - 单件服装单品
 * <p>
 * 由 DeepSeek 从参考图中解析得到，用户可自由勾选搭配。
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationItemDTO {

    /**
     * 单品名称，如「衬衫」「吊带」「外套」「短裙」「裤子」「袜子」「丝袜」
     */
    private String name;

    /**
     * 颜色，如「白底红花」
     */
    private String color;

    /**
     * 图案 / 配色细节，如「红色小碎花」「红白竖条纹」
     */
    private String pattern;

    /**
     * 材质，如「棉」
     */
    private String material;

    /**
     * 款式特征，如「宽松长袖」
     */
    private String style;

    /**
     * 该单品所属的参考图URL
     */
    private String sourceUrl;
}
