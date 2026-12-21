package com.rawchen.entity;

import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName(value = "gallery", autoResultMap = true)
public class Gallery extends BaseEntity {

    private String title;

    private String description;

    private String coverUrl;

    private String content;

    /**
     * 提示词（创作描述），用户发布的图集带此字段
     */
    private String prompt;

    /**
     * 画面比例，如 1:1 / 3:2 / 16:9
     */
    private String ratio;

    /**
     * 生成模型代码，如 gpt-image-2
     */
    private String model;

    /**
     * 发布者用户ID（后台创建的图集为空）
     */
    private Long publisherId;

    /**
     * 来源任务ID（同一任务重复发布时用于幂等）
     */
    private String sourceTaskId;

    /**
     * 发布时间
     */
    private LocalDateTime publishTime;

    /**
     * 参考图URL（JSON数组），发布图集时勾选“存储参考图”后随图集一并保存
     */
    private String referenceImageUrls;

    @TableField("status")
    private GalleryStatus status = GalleryStatus.DRAFT;

    private Integer viewCount = 0;

    private Integer likeCount = 0;

    private Integer favoriteCount = 0;

    private Integer commentCount = 0;

    private Integer downloadCount = 0;

    private String downloadLink;

    public enum GalleryStatus {
        DRAFT, PUBLISHED
    }
}
