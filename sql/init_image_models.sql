-- 新增可选图像模型（前台模型下拉数据源）
--
-- 【数据约定】
--   model_code 表示一个「价格点」：<基础模型> = 1K，<基础模型>-2k = 2K，<基础模型>-4k = 4K
--   provider 决定模型家族：OpenAI → GPT 家族，Google → Nano 家族
--   前台下拉按「基础模型」聚合展示，价格实时读取本表
--
-- 【重要】
--   下面的价格默认写成 0 且 enabled = 0（不会出现在前台下拉中），
--   请在「管理后台 → 模型价格管理」中填入实际价格并启用后才会生效；
--   也可直接执行 UPDATE 语句批量改成实际价格后启用。
--
--   说明：Nano 家族若未单独配置 2K/4K 价格点，会自动回退到共享的
--   gemini-3.1-flash-image-preview-2k / -4k 价格点与上游模型（与改造前行为一致）。

-- 1. GPT 家族（OpenAI）
INSERT IGNORE INTO `model_price` (`model_code`, `model_name`, `provider`, `price`, `description`, `enabled`, `sort_order`) VALUES
('gpt-image-2.6-flare', 'GPT Image 2.6 Flare', 'OpenAI', 0.00, 'GPT Image 2.6 Flare（1K分辨率）', 0, 10),
('gpt-image-2.6-flare-2k', 'GPT Image 2.6 Flare (2K)', 'OpenAI', 0.00, 'GPT Image 2.6 Flare（2K分辨率）', 0, 11),
('gpt-image-2.6-flare-4k', 'GPT Image 2.6 Flare (4K)', 'OpenAI', 0.00, 'GPT Image 2.6 Flare（4K分辨率）', 0, 12),
('gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst', 'OpenAI', 0.00, 'GPT Image 2.6 Sunburst（1K分辨率）', 0, 13),
('gpt-image-2.6-sunburst-2k', 'GPT Image 2.6 Sunburst (2K)', 'OpenAI', 0.00, 'GPT Image 2.6 Sunburst（2K分辨率）', 0, 14),
('gpt-image-2.6-sunburst-4k', 'GPT Image 2.6 Sunburst (4K)', 'OpenAI', 0.00, 'GPT Image 2.6 Sunburst（4K分辨率）', 0, 15),
('gpt-image-2.5-flare', 'GPT Image 2.5 Flare', 'OpenAI', 0.00, 'GPT Image 2.5 Flare（1K分辨率）', 0, 16),
('gpt-image-2.5-flare-2k', 'GPT Image 2.5 Flare (2K)', 'OpenAI', 0.00, 'GPT Image 2.5 Flare（2K分辨率）', 0, 17),
('gpt-image-2.5-flare-4k', 'GPT Image 2.5 Flare (4K)', 'OpenAI', 0.00, 'GPT Image 2.5 Flare（4K分辨率）', 0, 18),
('gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst', 'OpenAI', 0.00, 'GPT Image 2.5 Sunburst（1K分辨率）', 0, 19),
('gpt-image-2.5-sunburst-2k', 'GPT Image 2.5 Sunburst (2K)', 'OpenAI', 0.00, 'GPT Image 2.5 Sunburst（2K分辨率）', 0, 20),
('gpt-image-2.5-sunburst-4k', 'GPT Image 2.5 Sunburst (4K)', 'OpenAI', 0.00, 'GPT Image 2.5 Sunburst（4K分辨率）', 0, 21);

-- 2. Nano 家族（Google）
INSERT IGNORE INTO `model_price` (`model_code`, `model_name`, `provider`, `price`, `description`, `enabled`, `sort_order`) VALUES
('gemini-3.8-flash', 'Gemini 3.8 Flash', 'Google', 0.00, 'Gemini 3.8 Flash（1K分辨率）', 0, 30),
('gemini-3.8-flash-2k', 'Gemini 3.8 Flash (2K)', 'Google', 0.00, 'Gemini 3.8 Flash（2K分辨率）', 0, 31),
('gemini-3.8-flash-4k', 'Gemini 3.8 Flash (4K)', 'Google', 0.00, 'Gemini 3.8 Flash（4K分辨率）', 0, 32),
('gemini-3-pro-image', 'Gemini 3 Pro Image', 'Google', 0.00, 'Gemini 3 Pro Image（1K分辨率）', 0, 33),
('gemini-3-pro-image-2k', 'Gemini 3 Pro Image (2K)', 'Google', 0.00, 'Gemini 3 Pro Image（2K分辨率）', 0, 34),
('gemini-3-pro-image-4k', 'Gemini 3 Pro Image (4K)', 'Google', 0.00, 'Gemini 3 Pro Image（4K分辨率）', 0, 35),
('gemini-3.1-flash-image', 'Gemini 3.1 Flash Image', 'Google', 0.00, 'Gemini 3.1 Flash Image（1K分辨率）', 0, 36),
('gemini-3.1-flash-image-2k', 'Gemini 3.1 Flash Image (2K)', 'Google', 0.00, 'Gemini 3.1 Flash Image（2K分辨率）', 0, 37),
('gemini-3.1-flash-image-4k', 'Gemini 3.1 Flash Image (4K)', 'Google', 0.00, 'Gemini 3.1 Flash Image（4K分辨率）', 0, 38);

-- 3. 配置好价格后，批量启用（示例：按实际成本改价后再执行）
-- UPDATE `model_price` SET `price` = 0.04, `enabled` = 1 WHERE `model_code` = 'gpt-image-2.6-flare';
-- UPDATE `model_price` SET `price` = 0.20, `enabled` = 1 WHERE `model_code` = 'gpt-image-2.6-flare-2k';
-- UPDATE `model_price` SET `price` = 0.52, `enabled` = 1 WHERE `model_code` = 'gpt-image-2.6-flare-4k';

-- 4. 验证数据（前台下拉按基础模型聚合展示）
SELECT model_code, model_name, provider, price, enabled, sort_order
FROM model_price
WHERE deleted = 0
ORDER BY sort_order, id;
