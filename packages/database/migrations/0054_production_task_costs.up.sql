CREATE TABLE `production_task_cost` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `task_id` bigint unsigned NOT NULL,
  `revision` int unsigned NOT NULL,
  `basis` char(64) NOT NULL,
  `task_no` varchar(50) NOT NULL,
  `product_id` bigint unsigned NOT NULL,
  `product_name` varchar(50) NOT NULL,
  `unit` varchar(20) NOT NULL,
  `planned_quantity` int unsigned NOT NULL,
  `output_quantity` bigint unsigned NOT NULL,
  `total_amount` varchar(384) NOT NULL,
  `unit_cost` varchar(384) NOT NULL,
  `saved_by` bigint unsigned NOT NULL,
  `saved_by_name` varchar(64) NOT NULL,
  `saved_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_production_task_cost_revision` (`task_id`,`revision`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_task_cost_line` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cost_id` bigint unsigned NOT NULL,
  `issue_id` bigint unsigned NOT NULL,
  `order_no` varchar(100) NOT NULL,
  `material_id` bigint unsigned NOT NULL,
  `material_code` varchar(50) NOT NULL,
  `material_name` varchar(50) NOT NULL,
  `unit` varchar(20) NOT NULL,
  `batch_id` bigint unsigned NOT NULL,
  `batch_code` varchar(100) NOT NULL,
  `issued_quantity` int unsigned NOT NULL,
  `returned_quantity` int unsigned NOT NULL,
  `price_source` varchar(16) DEFAULT NULL,
  `unit_price` varchar(384) DEFAULT NULL,
  `amount` varchar(384) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_production_task_cost_line_issue` (`cost_id`,`issue_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
