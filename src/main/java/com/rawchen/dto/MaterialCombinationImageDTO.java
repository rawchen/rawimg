package com.rawchen.dto;

import lombok.Data;

import java.util.List;

/**
 * 组合服装 - 单张参考图的解析结果
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationImageDTO {

    /**
     * 参考图URL
     */
    private String url;

    /**
     * 该图解析出的服装单品
     */
    private List<MaterialCombinationItemDTO> items;
}
