ALTER TABLE production_task
  MODIFY task_no VARCHAR(50) NOT NULL,
  ADD COLUMN product_model VARCHAR(50) NULL AFTER task_type,
  ADD COLUMN market_owner_id BIGINT UNSIGNED NULL AFTER product_model,
  MODIFY owner_id BIGINT UNSIGNED NULL,
  MODIFY product_id BIGINT UNSIGNED NULL,
  MODIFY product_code VARCHAR(50) NULL,
  MODIFY product_name VARCHAR(50) NULL,
  MODIFY unit VARCHAR(20) NULL,
  ADD KEY idx_task_owner_status (owner_id, status),
  DROP INDEX uk_production_task_no,
  ADD COLUMN occupied_task_no VARCHAR(50) GENERATED ALWAYS AS
    (IF(status = 'cancelled' AND released_at IS NULL, NULL, task_no)) STORED,
  ADD UNIQUE KEY uk_production_task_no (occupied_task_no);

-- @statement
ALTER TABLE production_work_order MODIFY product_code VARCHAR(50) NULL, MODIFY product_name VARCHAR(50) NOT NULL;

-- @statement
ALTER TABLE production_output MODIFY product_code VARCHAR(50) NOT NULL, MODIFY product_name VARCHAR(50) NOT NULL;
