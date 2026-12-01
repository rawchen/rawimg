-- ============================================================================
-- 素材库 AI 生成记录
--   material_ai_record      一次 AI 生成 = 一组参考图 = 一条记录
--   material_ai_record_item 每条记录下每个素材类型的每次生成结果（含重新生成历史）
-- ============================================================================

-- ----------------------------
-- AI 生成记录表（批次头）
-- ----------------------------
CREATE TABLE IF NOT EXISTS `material_ai_record` (
  `id`              BIGINT       NOT NULL AUTO_INCREMENT,
  `batch_id`        VARCHAR(64)  NOT NULL COMMENT '批次ID',
  `reference_urls`  TEXT         DEFAULT NULL COMMENT '原始参考图URL列表(JSON数组)',
  `reference_count` INT          NOT NULL DEFAULT 0 COMMENT '参考图数量',
  `model`           VARCHAR(64)  DEFAULT NULL COMMENT '图像模型',
  `targets`         VARCHAR(255) DEFAULT NULL COMMENT '生成类型(JSON数组: portrait/costume/pose)',
  `status`          VARCHAR(32)  NOT NULL DEFAULT 'pending' COMMENT '批次状态: pending/running/done',
  `total`           INT          NOT NULL DEFAULT 0 COMMENT '目标总数',
  `completed`       INT          NOT NULL DEFAULT 0 COMMENT '已完成数',
  `confirmed_count` INT          NOT NULL DEFAULT 0 COMMENT '已确认入库数',
  `error_msg`       VARCHAR(1024) DEFAULT NULL COMMENT '批次错误信息',
  `create_time`     DATETIME     DEFAULT NULL,
  `update_time`     DATETIME     DEFAULT NULL,
  `deleted`         TINYINT      NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_batch` (`batch_id`, `deleted`),
  KEY `idx_create_time` (`create_time`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '素材库AI生成记录';

-- ----------------------------
-- AI 生成明细表（每个类型的每次生成结果）
-- ----------------------------
CREATE TABLE IF NOT EXISTS `material_ai_record_item` (
  `id`          BIGINT       NOT NULL AUTO_INCREMENT,
  `record_id`   BIGINT       NOT NULL COMMENT '关联记录ID',
  `batch_id`    VARCHAR(64)  NOT NULL COMMENT '批次ID',
  `target`      VARCHAR(32)  NOT NULL COMMENT '素材类型: portrait/costume/pose',
  `gen_round`   INT          NOT NULL DEFAULT 1 COMMENT '第几次生成: 1=首次, 2=第一次重新生成',
  `status`      VARCHAR(32)  NOT NULL DEFAULT 'pending' COMMENT '状态: pending/running/success/failed',
  `title`       VARCHAR(512) DEFAULT NULL COMMENT '标题(自动解析的标签)',
  `image_url`   VARCHAR(512) DEFAULT NULL COMMENT '预览图URL',
  `origin_url`  VARCHAR(512) DEFAULT NULL COMMENT '原图URL',
  `extra`       VARCHAR(2048) DEFAULT NULL COMMENT '标签JSON',
  `error_msg`   VARCHAR(1024) DEFAULT NULL COMMENT '失败原因',
  `asset_id`    BIGINT       DEFAULT NULL COMMENT '确认入库后的素材ID',
  `confirmed`   TINYINT      NOT NULL DEFAULT 0 COMMENT '是否已确认入库: 1=是',
  `cost_ms`     BIGINT       DEFAULT NULL COMMENT '耗时(毫秒)',
  `create_time` DATETIME     DEFAULT NULL,
  `update_time` DATETIME     DEFAULT NULL,
  `deleted`     TINYINT      NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_record_target` (`record_id`, `target`, `gen_round`),
  KEY `idx_batch` (`batch_id`),
  KEY `idx_asset` (`asset_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '素材库AI生成明细';
