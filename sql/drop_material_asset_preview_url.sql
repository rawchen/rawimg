-- =============================================
-- 删除 material_asset 表冗余字段 preview_url
-- 原因：preview_url 与 thumb_url 存储值完全一致（校验差异条数为 0），
--       统一使用 thumb_url（预览图 webp/jpg）作为唯一预览图字段
-- 创建日期: 2026-12-14
-- =============================================

-- 1) 校验差异条数，期望为 0；若不为 0 请先人工核对
SELECT COUNT(*) AS diff_count
FROM material_asset
WHERE thumb_url <> preview_url;

-- 2) 删除冗余列
ALTER TABLE `material_asset`
DROP COLUMN `preview_url`;
