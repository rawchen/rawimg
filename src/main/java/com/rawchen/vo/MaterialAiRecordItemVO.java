package com.rawchen.vo;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 素材库 AI 生成明细（某个素材类型的一次生成结果）。
 *
 * @author RawChen
 */
@Data
public class MaterialAiRecordItemVO {

    /**
     * 明细ID
     */
    private Long id;

    /**
     * 素材类型: portrait/costume/pose
     */
    private String target;

    /**
     * 素材类型中文名
     */
    private String targetLabel;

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
    private String error;

    /**
     * 确认入库后的素材ID
     */
    private Long assetId;

    /**
     * 是否已确认入库
     */
    private Boolean confirmed;

    /**
     * 耗时（毫秒）
     */
    private Long costMs;

    /**
     * 生成时间
     */
    private LocalDateTime createTime;
}
