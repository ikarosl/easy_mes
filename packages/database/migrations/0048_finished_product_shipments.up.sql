CREATE TABLE `finished_product_shipment` (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shipment_no VARCHAR(100) NOT NULL,
  task_id BIGINT UNSIGNED NOT NULL,
  task_no VARCHAR(100) NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  product_code VARCHAR(100) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  shipped_at DATETIME(3) NOT NULL,
  carrier VARCHAR(100) DEFAULT NULL,
  tracking_no VARCHAR(100) DEFAULT NULL,
  remark TEXT,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_finished_product_shipment_no (shipment_no),
  KEY idx_finished_product_shipment_task (task_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `shipment_outbound` (
  outbound_id BIGINT UNSIGNED NOT NULL,
  task_id BIGINT UNSIGNED NOT NULL,
  task_no VARCHAR(100) NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  shipment_id BIGINT UNSIGNED DEFAULT NULL,
  linked_by BIGINT UNSIGNED DEFAULT NULL,
  linked_at DATETIME(3) DEFAULT NULL,
  PRIMARY KEY (outbound_id),
  UNIQUE KEY uk_shipment_outbound_shipment (shipment_id),
  KEY idx_shipment_outbound_task (task_id, outbound_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
