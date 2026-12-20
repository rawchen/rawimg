-- ============================================================================
-- 组合服装（多图解析 → 自由搭配 → 生成组合服装素材）
--   material_combination 一次「上传多张素材图 → 逐张解析服装单品 → 自由搭配 → 生成」= 一条记录
-- ============================================================================

-- ----------------------------
-- 组合服装生成记录表
-- ----------------------------
CREATE TABLE IF NOT EXISTS `material_combination` (
  `id`              BIGINT       NOT NULL AUTO_INCREMENT,
  `batch_id`        VARCHAR(64)  NOT NULL COMMENT '批次ID',
  `reference_urls`  TEXT         DEFAULT NULL COMMENT '原始参考图URL列表(JSON数组)',
  `reference_count` INT          NOT NULL DEFAULT 0 COMMENT '参考图数量',
  `image_items`     TEXT         DEFAULT NULL COMMENT '每张参考图解析出的服装单品(JSON数组)',
  `selected_items`  TEXT         DEFAULT NULL COMMENT '用户最终搭配的服装单品(JSON数组)',
  `prompt`          TEXT         DEFAULT NULL COMMENT '本次使用的生成提示词',
  `model`           VARCHAR(64)  DEFAULT NULL COMMENT '图像模型',
  `size`            VARCHAR(32)  DEFAULT NULL COMMENT '生成尺寸',
  `ratio`           VARCHAR(16)  DEFAULT NULL COMMENT '画面比例',
  `status`          VARCHAR(32)  NOT NULL DEFAULT 'pending' COMMENT '状态: pending/running/success/failed',
  `title`           VARCHAR(512) DEFAULT NULL COMMENT '标题(搭配单品拼接)',
  `image_url`       VARCHAR(512) DEFAULT NULL COMMENT '预览图URL',
  `origin_url`      VARCHAR(512) DEFAULT NULL COMMENT '原图URL',
  `extra`           VARCHAR(2048) DEFAULT NULL COMMENT '扩展信息JSON',
  `error_msg`       VARCHAR(1024) DEFAULT NULL COMMENT '失败原因',
  `asset_id`        BIGINT       DEFAULT NULL COMMENT '确认入库后的素材ID',
  `confirmed`       TINYINT      NOT NULL DEFAULT 0 COMMENT '是否已确认入库: 1=是',
  `cost_ms`         BIGINT       DEFAULT NULL COMMENT '耗时(毫秒)',
  `create_time`     DATETIME     DEFAULT NULL,
  `update_time`     DATETIME     DEFAULT NULL,
  `deleted`         TINYINT      NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_batch` (`batch_id`, `deleted`),
  KEY `idx_create_time` (`create_time`),
  KEY `idx_asset` (`asset_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '组合服装生成记录';
