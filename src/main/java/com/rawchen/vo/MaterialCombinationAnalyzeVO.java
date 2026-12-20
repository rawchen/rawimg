package com.rawchen.vo;

import lombok.Data;

import java.util.List;

/**
 * 组合服装 - 解析结果（每张图一组服装单品）
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationAnalyzeVO {

    /**
     * 每张参考图的解析结果
     */
    private List<MaterialCombinationImageVO> images;
}
