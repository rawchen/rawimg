package com.rawchen.dto;

import lombok.Data;

import java.util.List;

/**
 * 素材库 AI 生成 - 确认入库请求参数。
 * <p>
 * 生成结果默认不会入库，需要前端在用户确认后调用确认接口。
 *
 * @author RawChen
 */
@Data
public class MaterialAiConfirmDTO {

    /**
     * 需要确认入库的素材类型：portrait / costume / pose
     * <p>
     * 为空时表示确认本批次全部生成成功的素材。
     */
    private List<String> targets;
}
