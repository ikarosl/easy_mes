CREATE TABLE `inventory_material_allocation` (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  demand_id BIGINT UNSIGNED NOT NULL,
  batch_id BIGINT UNSIGNED NOT NULL,
  allocated_quantity INT UNSIGNED NOT NULL,
  released_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  released_by BIGINT UNSIGNED DEFAULT NULL,
  released_at DATETIME(3) DEFAULT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY idx_material_allocation_demand (demand_id, id),
  KEY idx_material_allocation_batch (batch_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
ALTER TABLE `outbound_detail`
  ADD COLUMN material_allocation_id BIGINT UNSIGNED DEFAULT NULL,
  ADD COLUMN production_task_id BIGINT UNSIGNED DEFAULT NULL,
  ADD COLUMN production_work_order_id BIGINT UNSIGNED DEFAULT NULL,
  ADD COLUMN production_product_id BIGINT UNSIGNED DEFAULT NULL,
  ADD KEY idx_outbound_detail_material_allocation (material_allocation_id, id),
  ADD KEY idx_outbound_detail_production_task_order (production_task_id, production_work_order_id, id);

-- @statement
ALTER TABLE `inbound_detail`
  ADD COLUMN original_issue_detail_id BIGINT UNSIGNED DEFAULT NULL,
  ADD KEY idx_inbound_detail_original_issue (original_issue_detail_id, id);

-- @statement
ALTER TABLE `outbound_order` MODIFY COLUMN reason TEXT NULL;
