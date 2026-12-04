CREATE TABLE `procurement_receipt` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `receipt_no` varchar(100) NOT NULL,
  `purchase_order_id` bigint unsigned NOT NULL,
  `received_at` datetime(3) NOT NULL,
  `handover_evidence` text,
  `remark` text,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `is_voided` tinyint NOT NULL DEFAULT '0',
  `void_reason` text,
  `voided_by` bigint unsigned DEFAULT NULL,
  `voided_at` datetime(3) DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_procurement_receipt_no` (`receipt_no`),
  KEY `idx_procurement_receipt_order` (`purchase_order_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `procurement_receipt_line` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `receipt_id` bigint unsigned NOT NULL,
  `line_no` int unsigned NOT NULL,
  `purchase_order_line_id` bigint unsigned NOT NULL,
  `received_quantity` int unsigned NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_procurement_receipt_line_no` (`receipt_id`,`line_no`),
  UNIQUE KEY `uk_procurement_receipt_order_line` (`receipt_id`,`purchase_order_line_id`),
  KEY `idx_receipt_line_purchase` (`purchase_order_line_id`,`receipt_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `procurement_receipt_handling` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `receipt_line_id` bigint unsigned NOT NULL,
  `note` text NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_receipt_handling_line` (`receipt_line_id`,`created_at`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
