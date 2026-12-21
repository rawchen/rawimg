-- 为 gallery 表添加“用户发布图集”相关字段
-- 用途：把 AI 图像创作的结果发布到公共图集列表，展示提示词、比例、模型、发布日期
-- 执行时间：2026-12-21

USE rawimg;

-- 提示词（列表展示可截断，详情页展示完整）
ALTER TABLE gallery ADD COLUMN prompt VARCHAR(2000) DEFAULT NULL COMMENT '提示词（创作描述）' AFTER content;

-- 画面比例，如 1:1 / 3:2 / 16:9
ALTER TABLE gallery ADD COLUMN ratio VARCHAR(20) DEFAULT NULL COMMENT '画面比例' AFTER prompt;

-- 生成模型代码，如 gpt-image-2 / gemini-3.1-flash-image
ALTER TABLE gallery ADD COLUMN model VARCHAR(64) DEFAULT NULL COMMENT '生成模型' AFTER ratio;

-- 发布者用户ID（后台创建的图集为空）
ALTER TABLE gallery ADD COLUMN publisher_id BIGINT DEFAULT NULL COMMENT '发布者用户ID' AFTER model;

-- 来源任务ID（用于同一任务重复发布时幂等）
ALTER TABLE gallery ADD COLUMN source_task_id VARCHAR(64) DEFAULT NULL COMMENT '来源任务ID' AFTER publisher_id;

-- 发布时间
ALTER TABLE gallery ADD COLUMN publish_time DATETIME DEFAULT NULL COMMENT '发布时间' AFTER source_task_id;

-- 加速查询：同一用户 + 来源任务的幂等校验
CREATE INDEX idx_gallery_source_task ON gallery (publisher_id, source_task_id);

-- 加速查询：按发布时间排序
CREATE INDEX idx_gallery_publish_time ON gallery (publish_time);

-- 验证字段是否添加成功
SELECT COLUMN_NAME, COLUMN_TYPE, COLUMN_COMMENT
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = 'rawimg'
AND TABLE_NAME = 'gallery'
AND COLUMN_NAME IN ('prompt', 'ratio', 'model', 'publisher_id', 'source_task_id', 'publish_time');
