package com.rawchen.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 组合服装生成记录。
 * <p>
 * 一次「上传多张素材图 → 逐张解析服装单品 → 自由搭配 → 生成组合服装素材」= 一条记录。
 *
 * @author RawChen
 * @date 2026-12-20
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("material_combination")
public class MaterialCombination extends BaseEntity {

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
     * 每张参考图解析出的服装单品（JSON数组）
     */
    private String imageItems;

    /**
     * 用户最终搭配的服装单品（JSON数组）
     */
    private String selectedItems;

    /**
     * 本次使用的生成提示词
     */
    private String prompt;

    /**
     * 图像模型
     */
    private String model;

    /**
     * 生成尺寸
     */
    private String size;

    /**
     * 画面比例
     */
    private String ratio;

    /**
     * 状态: pending/running/success/failed
     */
    private String status;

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
