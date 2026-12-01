package com.rawchen.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 素材库 AI 生成明细（某个素材类型的一次生成结果）。
 * <p>
 * 重新生成会在同一批次下追加新行（gen_round 递增），旧行作为历史保留。
 *
 * @author RawChen
 * @date 2026-12-01
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("material_ai_record_item")
public class MaterialAiRecordItem extends BaseEntity {

    /**
     * 关联记录ID
     */
    private Long recordId;

    /**
     * 批次ID
     */
    private String batchId;

    /**
     * 素材类型: portrait/costume/pose
     */
    private String target;

    /**
     * 第几次生成: 1=首次, 2=第一次重新生成
     */
    private Integer genRound;

    /**
     * 状态: pending/running/success/failed
     */
    private String status;

    /**
     * 标题（自动解析的标签）
     */
    private String title;

    /**
     * 预览图URL
     */
    private String imageUrl;

    /**
     * 原图URL
     */
    private String originUrl;

    /**
     * 标签JSON
     */
    private String extra;

    /**
     * 失败原因
     */
    private String errorMsg;

    /**
     * 确认入库后的素材ID
     */
    private Long assetId;

    /**
     * 是否已确认入库: 1=是
     */
    private Integer confirmed;

    /**
     * 耗时（毫秒）
     */
    private Long costMs;
}
