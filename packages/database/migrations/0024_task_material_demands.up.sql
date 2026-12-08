CREATE TABLE `production_material_request` (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  work_order_id BIGINT UNSIGNED DEFAULT NULL,
  request_kind VARCHAR(20) NOT NULL,
  planned_quantity INT UNSIGNED DEFAULT NULL,
  reason TEXT,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_material_request_task_kind (task_id, request_kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_material_demand` (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id BIGINT UNSIGNED NOT NULL,
  material_variant_id BIGINT UNSIGNED NOT NULL,
  variant_code VARCHAR(122) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  quantity_per_unit INT UNSIGNED DEFAULT NULL,
  requested_quantity INT UNSIGNED NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  closed_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  retained_for_work_order_id BIGINT UNSIGNED DEFAULT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_material_demand_request_variant (request_id, material_variant_id),
  KEY idx_material_demand_variant_status (material_variant_id, status),
  KEY idx_material_demand_retained_order (retained_for_work_order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
