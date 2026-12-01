package com.rawchen.vo;

import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.List;

/**
 * 素材库 AI 生成记录明细（含各素材类型的历史生成结果）。
 *
 * @author RawChen
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class MaterialAiRecordDetailVO extends MaterialAiRecordVO {

    /**
     * 生成明细（按素材类型分组展示，包含重新生成历史）
     */
    private List<MaterialAiRecordItemVO> items;
}
