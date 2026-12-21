package com.rawchen.dto;

import lombok.Data;

/**
 * 用户发布图集响应
 */
@Data
public class GalleryPublishResponse {

    /**
     * 图集ID
     */
    private Long galleryId;

    /**
     * 首张预览图
     */
    private String coverUrl;

    /**
     * 是否为重复发布（同一任务此前已发布过，返回已存在的图集）
     */
    private boolean duplicated;

    public GalleryPublishResponse() {
    }

    public GalleryPublishResponse(Long galleryId, String coverUrl, boolean duplicated) {
        this.galleryId = galleryId;
        this.coverUrl = coverUrl;
        this.duplicated = duplicated;
    }
}
