ALTER TABLE procurement_order
  ADD COLUMN task_id BIGINT UNSIGNED NULL AFTER supplier_id,
  ADD COLUMN task_no_snapshot VARCHAR(50) NULL AFTER task_id,
  ADD KEY idx_procurement_order_task (task_id, id);

-- @statement
CREATE TABLE procurement_order_demand (
  purchase_order_id BIGINT UNSIGNED NOT NULL,
  material_id BIGINT UNSIGNED NOT NULL,
  demand_id BIGINT UNSIGNED NOT NULL,
  outstanding_quantity BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (purchase_order_id, material_id, demand_id),
  KEY idx_procurement_demand_order (demand_id, purchase_order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
