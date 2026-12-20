package com.rawchen.dto;

import lombok.Data;

import java.util.List;

/**
 * 组合服装 - 解析服装单品请求
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationAnalyzeDTO {

    /**
     * 上传的参考图URL列表（每张图单独解析一组服装单品）
     */
    private List<String> referenceUrls;
}
