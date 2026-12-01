package com.rawchen.vo;

import lombok.Data;

/**
 * 素材库 AI 生成结果项（单个素材类型）
 * <p>
 * 该对象在生成线程中写入、在 HTTP 查询线程中读取，
 * 因此可变字段使用 volatile 保证可见性。
 *
 * @author RawChen
 */
@Data
public class MaterialAiGenerateItemVO {

    /**
     * 素材类型：portrait / costume / pose
     */
    private String target;

    /**
     * 素材类型中文名
     */
    private String targetLabel;

    /**
     * 状态：pending=排队中 running=生成中 success=成功 failed=失败
     */
    private volatile String status;

    /**
     * 大类：portrait / costume / pose
     */
    private String groupType;

    /**
     * 子库：portrait_face / costume_real / pose
     */
    private String libraryType;

    /**
     * 分类编码（自定义分类固定为 custom）
     */
    private String categoryCode;

    /**
     * 分类名称（自定义分类固定为 自定义）
     */
    private String categoryName;

    /**
     * 自动解析出的中文标题（发型 / 服装 / 姿态描述）
     */
    private volatile String title;

    /**
     * 生成尺寸（宽x高，按素材类型固定）
     */
    private volatile String size;

    /**
     * 画面比例（如 4:5 / 2:3 / 3:4）
     */
    private volatile String ratio;

    /**
     * 生成图片预览地址（OSS 压缩样式：xxx?x-oss-process=style/compress）
     */
    private volatile String imageUrl;

    /**
     * 生成图片原图地址（OSS）
     */
    private volatile String originUrl;

    /**
     * 落库后的素材ID（确认入库后才有值）
     */
    private volatile Long assetId;

    /**
     * 是否已确认入库。
     * <p>
     * 生成成功只是产生待确认结果，由用户点击「确认新增」后才真正写入素材库。
     */
    private volatile Boolean confirmed;

    /**
     * 第几次生成: 1=首次, 2=第一次重新生成
     */
    private volatile Integer genRound;

    /**
     * 扩展信息 JSON（发型 / 服装 / 姿态等结构化标签）
     */
    private volatile String extra;

    /**
     * 失败原因
     */
    private volatile String error;
}
