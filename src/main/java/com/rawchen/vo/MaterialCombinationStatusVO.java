package com.rawchen.vo;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 组合服装 - 生成记录 / 任务状态（供前端轮询与列表展示）
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
public class MaterialCombinationStatusVO {

    /**
     * 记录ID
     */
    private Long id;

    /**
     * 批次ID
     */
    private String batchId;

    /**
     * 状态: pending=排队中 running=生成中 success=成功 failed=失败
     */
    private String status;

    /**
     * 原始参考图URL列表
     */
    private List<String> referenceUrls;

    /**
     * 每张参考图的解析结果
     */
    private List<MaterialCombinationImageVO> images;

    /**
     * 用户最终搭配的服装单品
     */
    private List<MaterialCombinationItemVO> selectedItems;

    /**
     * 本次使用的生成提示词
     */
    private String prompt;

    /**
     * 图像模型
     */
    private String model;

    /**
     * 生成尺寸，如 1024x1536
     */
    private String size;

    /**
     * 画面比例，如 2:3
     */
    private String ratio;

    /**
     * 标题（搭配单品拼接）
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
     * 扩展信息JSON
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
     * 创建时间
     */
    private LocalDateTime createTime;
}
