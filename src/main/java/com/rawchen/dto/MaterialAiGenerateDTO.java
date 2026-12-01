package com.rawchen.dto;

import lombok.Data;

import java.util.List;

/**
 * 素材库 AI 生成请求参数。
 * <p>
 * 用于「上传 1~5 张系列实拍图 → 一次性生成人物/服装/姿态三类素材」。
 * <p>
 * 生成尺寸按素材类型固定，不支持外部指定：
 * 人物素材库 4:5（1024x1280）、服装素材库 2:3（1024x1536）、姿态库 3:4（1152x1536）。
 *
 * @author RawChen
 */
@Data
public class MaterialAiGenerateDTO {

    /**
     * 系列实拍图 URL 列表（1~5 张，已上传到 OSS）
     */
    private List<String> referenceUrls;

    /**
     * 需要生成的素材类型：portrait=人物素材库 costume=服装素材库 pose=姿态库
     * <p>
     * 为空时默认生成全部三类。
     */
    private List<String> targets;

    /**
     * 图像模型，默认 gpt-image-2
     */
    private String model;
}
