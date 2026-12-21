-- ============================================================
-- 修复 access_log 表列名与实体 AccessLog 映射不一致的问题
--
-- 实体 com.rawchen.entity.AccessLog 的映射为：
--   ip     -> ip_address
--   region -> ip_location
--   action -> access_type
--
-- 部分环境的 access_log 表仍是旧列名(ip / region / action)，
-- 导致写入访问日志时报错：
--   Unknown column 'ip_address' in 'field list'
-- 并连带导致图集列表接口 500、图集详情接口返回失败。
--
-- 本脚本兼容两种存量状态，可重复执行：
--   1) 旧列名存在 -> 直接重命名
--   2) 新列名不存在且旧列名也不存在 -> 新增列
--   3) 新列名已存在 -> 跳过
-- ============================================================

USE rawimg;

-- ---------- ip -> ip_address ----------
SET @has_new := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'ip_address');
SET @has_old := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'ip');
SET @stmt := IF(@has_new > 0,
    'SELECT ''skip: ip_address already exists'' AS msg',
    IF(@has_old > 0,
        'ALTER TABLE access_log CHANGE COLUMN ip ip_address VARCHAR(50) NULL COMMENT ''访问IP''',
        'ALTER TABLE access_log ADD COLUMN ip_address VARCHAR(50) NULL COMMENT ''访问IP'''));
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------- region -> ip_location ----------
SET @has_new := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'ip_location');
SET @has_old := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'region');
SET @stmt := IF(@has_new > 0,
    'SELECT ''skip: ip_location already exists'' AS msg',
    IF(@has_old > 0,
        'ALTER TABLE access_log CHANGE COLUMN region ip_location VARCHAR(255) NULL COMMENT ''IP归属地''',
        'ALTER TABLE access_log ADD COLUMN ip_location VARCHAR(255) NULL COMMENT ''IP归属地'''));
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------- action -> access_type ----------
SET @has_new := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'access_type');
SET @has_old := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'action');
SET @stmt := IF(@has_new > 0,
    'SELECT ''skip: access_type already exists'' AS msg',
    IF(@has_old > 0,
        'ALTER TABLE access_log CHANGE COLUMN action access_type VARCHAR(20) NULL COMMENT ''访问类型''',
        'ALTER TABLE access_log ADD COLUMN access_type VARCHAR(20) NULL COMMENT ''访问类型'''));
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------- 兼容场景：新旧列同时存在时同步历史数据 ----------
SET @has_old_ip := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'ip');
SET @has_old_region := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'region');
SET @has_old_action := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_log' AND COLUMN_NAME = 'action');

SET @stmt := IF(@has_old_ip > 0,
    'UPDATE access_log SET ip_address = ip WHERE ip_address IS NULL', 'SELECT 1');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt := IF(@has_old_region > 0,
    'UPDATE access_log SET ip_location = region WHERE ip_location IS NULL', 'SELECT 1');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

SET @stmt := IF(@has_old_action > 0,
    'UPDATE access_log SET access_type = action WHERE access_type IS NULL', 'SELECT 1');
PREPARE s FROM @stmt; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------- 结果校验 ----------
SHOW COLUMNS FROM access_log;
