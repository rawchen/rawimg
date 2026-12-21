package com.rawchen.dto;

import com.rawchen.entity.Gallery;
import lombok.Data;

import java.time.LocalDateTime;

@Data
public class GalleryResponse {
    private Long id;
    private String title;
    private String description;
    private String coverUrl;
    private String status;
    private Integer viewCount;
    private Integer likeCount;
    private Integer favoriteCount;
    private Integer commentCount;
    private Integer downloadCount;
    private LocalDateTime createTime;
    /**
     * 提示词（列表可截断展示）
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
}
