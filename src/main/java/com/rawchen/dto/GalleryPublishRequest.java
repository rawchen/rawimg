package com.rawchen.dto;

import lombok.Data;

import java.util.List;

/**
 * 用户发布图集请求
 */
@Data
public class GalleryPublishRequest {

    /**
     * 来源任务ID（生成历史 / 生成后发布时传入，服务端据此取提示词、比例、模型与图片）
     */
    private String taskId;

    /**
     * 直接指定要发布的图片URL列表（可与 taskId 同时传入）
     */
    private List<String> imageUrls;

    /**
     * 图集标题（为空时根据提示词自动生成）
     */
    private String title;

    /**
     * 图集简介
     */
    private String description;

    /**
     * 提示词（为空时取来源任务的提示词）
     */
    private String prompt;

    /**
     * 是否一并存储参考图（为空时默认 true，即勾选状态）
     */
    private Boolean storeReferenceImages;

    /**
     * 直接指定要存储的参考图URL列表（为空时取来源任务的参考图）
     */
    private List<String> referenceImageUrls;
}
