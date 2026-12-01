package com.rawchen.vo;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 素材库 AI 生成记录（列表用）。
 *
 * @author RawChen
 */
@Data
public class MaterialAiRecordVO {

    /**
     * 记录ID
     */
    private Long id;

    /**
     * 批次ID
     */
    private String batchId;

    /**
     * 原始参考图URL列表
     */
    private List<String> referenceUrls;

    /**
     * 参考图数量
     */
    private Integer referenceCount;

    /**
     * 图像模型
     */
    private String model;

    /**
     * 生成类型: portrait/costume/pose
     */
    private List<String> targets;

    /**
     * 批次状态: pending/running/done
     */
    private String status;

    /**
     * 目标总数
     */
    private Integer total;

    /**
     * 已完成数
     */
    private Integer completed;

    /**
     * 已确认入库数
     */
    private Integer confirmedCount;

    /**
     * 批次错误信息
     */
    private String error;

    /**
     * 创建时间
     */
    private LocalDateTime createTime;
}
