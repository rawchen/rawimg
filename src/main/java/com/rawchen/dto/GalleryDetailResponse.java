package com.rawchen.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Data
public class GalleryDetailResponse {
    private Long id;
    private String title;
    private String description;
    private String coverUrl;
    private String content;
    private Integer viewCount;
    private Integer likeCount;
    private Integer favoriteCount;
    private Integer commentCount;
    private Integer downloadCount;
    private LocalDateTime createTime;
    /**
     * 提示词（完整）
     */
    private String prompt;
    /**
     * 画面比例，如 1:1 / 16:9
     */
    private String ratio;
    /**
     * 生成模型代码
     */
    private String model;
    /**
     * 发布日期
     */
    private LocalDateTime publishTime;
    /**
     * 参考图URL列表（发布时勾选“存储参考图”才有值）
     */
    private List<String> referenceImageUrls;
    private boolean vip;
    private boolean locked;
    private Integer previewLimit;
    private Integer totalImageCount;
    private List<GalleryImageResponse> images;
    private boolean liked;
    private boolean favorited;

    @Data
    public static class GalleryImageResponse {
        private Long id;
        private String url;
        private String description;
        private Integer sortOrder;
    }
}
