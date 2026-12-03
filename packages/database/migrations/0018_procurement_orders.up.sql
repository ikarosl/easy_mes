CREATE TABLE `procurement_order` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `purchase_no` varchar(100) NOT NULL,
  `supplier_id` bigint unsigned NOT NULL,
  `status` varchar(24) NOT NULL DEFAULT 'draft',
  `remark` text,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ordered_by` bigint unsigned DEFAULT NULL,
  `ordered_at` datetime(3) DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_procurement_order_no` (`purchase_no`),
  KEY `idx_procurement_order_supplier` (`supplier_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `procurement_order_line` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `purchase_order_id` bigint unsigned NOT NULL,
  `line_no` int unsigned NOT NULL,
  `material_variant_id` bigint unsigned NOT NULL,
  `material_code_snapshot` varchar(100) NOT NULL,
  `variant_code_snapshot` varchar(122) NOT NULL,
  `unit_snapshot` varchar(20) NOT NULL,
  `planned_quantity` int unsigned NOT NULL,
  `gift_quantity` bigint unsigned NOT NULL DEFAULT 0,
  `pricing_status` varchar(24) NOT NULL DEFAULT 'standard',
  `pricing_note` text,
  `tax_exclusive_amount` varchar(100) DEFAULT NULL,
  `tax_inclusive_amount` varchar(100) DEFAULT NULL,
  `tax_rate_percent` decimal(7,4) NOT NULL DEFAULT 13,
  `total_amount` varchar(128) DEFAULT NULL,
  `total_amount_source` varchar(16) DEFAULT NULL,
  `status` varchar(24) NOT NULL DEFAULT 'draft',
  `origin_order_line_id` bigint unsigned DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_procurement_order_line_no` (`purchase_order_id`, `line_no`),
  UNIQUE KEY `uk_procurement_order_variant` (`purchase_order_id`, `material_variant_id`),
  KEY `idx_procurement_order_origin` (`origin_order_line_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
