package com.rawchen.vo;

import lombok.Data;

import java.util.List;

/**
 * 素材库 AI 生成任务状态（供前端轮询）
 *
 * @author RawChen
 */
@Data
public class MaterialAiGenerateStatusVO {

    /**
     * 批次ID
     */
    private String batchId;

    /**
     * 批次状态：pending=排队中 running=生成中 done=已结束
     */
    private String status;

    /**
     * 本批次素材类型总数
     */
    private Integer total;

    /**
     * 已完成（成功或失败）的数量
     */
    private Integer completed;

    /**
     * 已确认入库的数量
     */
    private Integer confirmedCount;

    /**
     * 各素材类型的生成结果
     */
    private List<MaterialAiGenerateItemVO> items;

    /**
     * 批次级错误信息
     */
    private String error;
}
