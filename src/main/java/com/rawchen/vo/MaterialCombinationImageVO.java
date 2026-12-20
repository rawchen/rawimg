package com.rawchen.vo;

import lombok.Data;

import java.util.List;

/**
 * 组合服装 - 单张参考图的解析结果
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationImageVO {

    /**
     * 参考图URL
     */
    private String url;

    /**
     * 该图解析出的服装单品（前端渲染成多选列表）
     */
    private List<MaterialCombinationItemVO> items;

    /**
     * 解析失败原因（解析成功时为空）
     */
    private String error;
}
