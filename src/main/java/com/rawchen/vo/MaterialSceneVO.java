package com.rawchen.vo;

import lombok.Data;

/**
 * 换装地点背景VO
 * <p>
 * 用于 AI 智能换装页的「地点背景」下拉框，与「画面风格」分开搭配。
 * scenePrompt 为拼接进最终提示词的背景描述。
 */
@Data
public class MaterialSceneVO {

    /**
     * 背景编码
     */
    private String code;

    /**
     * 背景名称（中文）
     */
    private String name;

    /**
     * 背景描述（拼接进提示词）
     */
    private String scenePrompt;
}
