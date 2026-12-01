package com.rawchen.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 素材库 AI 生成记录（一次生成 = 一组参考图 = 一条记录）。
 * <p>
 * 明细见 {@link MaterialAiRecordItem}，其中每一行代表某个素材类型的一次生成结果
 * （重新生成会追加新行，保留历史）。
 *
 * @author RawChen
 * @date 2026-12-01
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("material_ai_record")
public class MaterialAiRecord extends BaseEntity {

    /**
     * 批次ID（前端轮询用）
     */
    private String batchId;

    /**
     * 原始参考图URL列表（JSON数组）
     */
    private String referenceUrls;

    /**
     * 参考图数量
     */
    private Integer referenceCount;

    /**
     * 图像模型
     */
    private String model;

    /**
     * 生成类型（JSON数组：portrait/costume/pose）
     */
    private String targets;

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
    private String errorMsg;
}
