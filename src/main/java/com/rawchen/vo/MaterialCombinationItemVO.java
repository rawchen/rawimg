package com.rawchen.vo;

import lombok.Data;

/**
 * 组合服装 - 单件服装单品
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationItemVO {

    /**
     * 单品名称，如「衬衫」「吊带」「外套」「短裙」「裤子」「袜子」「丝袜」
     */
    private String name;

    /**
     * 颜色
     */
    private String color;

    /**
     * 图案 / 配色细节，如「红色小碎花」「红白竖条纹」
     */
    private String pattern;

    /**
     * 材质
     */
    private String material;

    /**
     * 款式特征
     */
    private String style;

    /**
     * 该单品所属的参考图URL
     */
    private String sourceUrl;
}
