CREATE TABLE `inbound_order` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `inbound_no` varchar(100) NOT NULL,
  `item_kind` varchar(24) NOT NULL,
  `source_type` varchar(30) NOT NULL,
  `status` varchar(24) NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `reason` text NOT NULL,
  `remark` text,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL,
  `confirmed_by` bigint unsigned DEFAULT NULL,
  `confirmed_at` datetime(3) DEFAULT NULL,
  `cancelled_by` bigint unsigned DEFAULT NULL,
  `cancelled_at` datetime(3) DEFAULT NULL,
  `cancel_reason` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_inbound_order_no` (`inbound_no`),
  KEY `idx_inbound_order_item_kind` (`item_kind`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `inbound_detail` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `inbound_id` bigint unsigned NOT NULL,
  `line_no` int unsigned NOT NULL,
  `target_mode` varchar(16) NOT NULL,
  `new_batch_key` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin DEFAULT NULL,
  `batch_id` bigint unsigned DEFAULT NULL,
  `material_variant_id` bigint unsigned DEFAULT NULL,
  `product_id` bigint unsigned DEFAULT NULL,
  `quantity` int unsigned NOT NULL,
  `item_code_snapshot` varchar(122) NOT NULL,
  `item_name_snapshot` varchar(200) NOT NULL,
  `unit_snapshot` varchar(20) NOT NULL,
  `remark` text,
  `is_removed` tinyint NOT NULL DEFAULT '0',
  `corrects_transaction_id` bigint unsigned DEFAULT NULL,
  `purchase_order_line_id` bigint unsigned DEFAULT NULL,
  `procurement_receipt_line_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_inbound_detail_line` (`inbound_id`,`line_no`),
  KEY `idx_inbound_detail_correction` (`corrects_transaction_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `outbound_order` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `outbound_no` varchar(100) NOT NULL,
  `item_kind` varchar(24) NOT NULL,
  `source_type` varchar(30) NOT NULL,
  `status` varchar(24) NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `reason` text NOT NULL,
  `remark` text,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL,
  `confirmed_by` bigint unsigned DEFAULT NULL,
  `confirmed_at` datetime(3) DEFAULT NULL,
  `cancelled_by` bigint unsigned DEFAULT NULL,
  `cancelled_at` datetime(3) DEFAULT NULL,
  `cancel_reason` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_outbound_order_no` (`outbound_no`),
  KEY `idx_outbound_order_item_kind` (`item_kind`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `outbound_detail` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `outbound_id` bigint unsigned NOT NULL,
  `line_no` int unsigned NOT NULL,
  `batch_id` bigint unsigned NOT NULL,
  `material_variant_id` bigint unsigned DEFAULT NULL,
  `product_id` bigint unsigned DEFAULT NULL,
  `quantity` int unsigned NOT NULL,
  `item_code_snapshot` varchar(122) NOT NULL,
  `item_name_snapshot` varchar(200) NOT NULL,
  `unit_snapshot` varchar(20) NOT NULL,
  `remark` text,
  `is_removed` tinyint NOT NULL DEFAULT '0',
  `corrects_transaction_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_outbound_detail_line` (`outbound_id`,`line_no`),
  KEY `idx_outbound_detail_correction` (`corrects_transaction_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `item_batch` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `batch_code` varchar(100) NOT NULL,
  `material_variant_id` bigint unsigned DEFAULT NULL,
  `product_id` bigint unsigned DEFAULT NULL,
  `item_code_snapshot` varchar(122) NOT NULL,
  `unit_snapshot` varchar(20) NOT NULL,
  `batch_status` varchar(24) NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_item_batch_code` (`batch_code`),
  KEY `idx_item_batch_material_variant` (`material_variant_id`,`id`),
  KEY `idx_item_batch_product` (`product_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `inventory_transaction` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `batch_id` bigint unsigned NOT NULL,
  `stock_status` varchar(24) NOT NULL,
  `quantity_change` int NOT NULL,
  `detail_type` varchar(24) NOT NULL,
  `detail_id` bigint unsigned NOT NULL,
  `posted_by` bigint unsigned NOT NULL,
  `posted_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_inventory_transaction_detail` (`detail_type`,`detail_id`),
  KEY `idx_inventory_transaction_batch` (`batch_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `inventory_batch_balance` (
  `batch_id` bigint unsigned NOT NULL,
  `stock_status` varchar(24) NOT NULL,
  `current_quantity` bigint NOT NULL DEFAULT '0',
  PRIMARY KEY (`batch_id`,`stock_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `inventory_material_variant_balance` (
  `material_variant_id` bigint unsigned NOT NULL,
  `material_id` bigint unsigned NOT NULL,
  `stock_status` varchar(24) NOT NULL,
  `batch_status` varchar(24) NOT NULL,
  `current_quantity` bigint NOT NULL DEFAULT '0',
  PRIMARY KEY (`material_variant_id`,`stock_status`,`batch_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
