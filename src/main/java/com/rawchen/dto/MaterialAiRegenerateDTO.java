package com.rawchen.dto;

import lombok.Data;

/**
 * 素材库 AI 生成 - 重新生成请求参数。
 * <p>
 * 用于对单个素材类型（如只有人物素材不满意）单独重新生成，
 * 会复用原批次的参考图与图像模型。
 *
 * @author RawChen
 */
@Data
public class MaterialAiRegenerateDTO {

    /**
     * 需要重新生成的素材类型：portrait / costume / pose
     */
    private String target;
}
