-- 为 gallery 表添加“参考图”字段
-- 用途：发布图集时用户可勾选“存储参考图”，勾选后参考图（JSON数组）随图集一并保存并展示
-- 执行时间：2026-12-21

USE rawimg;

-- 参考图URL（JSON数组，与 image_task.reference_image_urls 保持一致）
ALTER TABLE gallery ADD COLUMN reference_image_urls TEXT DEFAULT NULL COMMENT '参考图URL（JSON数组）' AFTER publish_time;

-- 验证字段是否添加成功
SELECT COLUMN_NAME, COLUMN_TYPE, COLUMN_COMMENT
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = 'rawimg'
AND TABLE_NAME = 'gallery'
AND COLUMN_NAME = 'reference_image_urls';
