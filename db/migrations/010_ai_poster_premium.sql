-- Marks AI posters made with "Premium design" (the best model) rather than
-- the low-cost daily model. Safe to run more than once.

SET @has_premium = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'marketing_ai_posters' AND column_name = 'premium'
);
SET @sql = IF(@has_premium = 0,
  'ALTER TABLE marketing_ai_posters ADD COLUMN premium BOOLEAN NOT NULL DEFAULT FALSE AFTER option_no',
  'SELECT 1');
PREPARE statement FROM @sql;
EXECUTE statement;
DEALLOCATE PREPARE statement;
