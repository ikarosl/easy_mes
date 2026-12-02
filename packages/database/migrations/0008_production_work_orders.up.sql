CREATE TABLE `production_work_order` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `work_order_no` varchar(100) NOT NULL,
  `order_type` varchar(30) NOT NULL,
  `product_id` bigint unsigned DEFAULT NULL,
  `product_code` varchar(100) DEFAULT NULL,
  `product_name` varchar(200) NOT NULL,
  `product_spec` varchar(255) DEFAULT NULL,
  `unit` varchar(20) NOT NULL,
  `planned_quantity` int unsigned NOT NULL,
  `owner_id` bigint unsigned DEFAULT NULL,
  `customer_name` varchar(255) DEFAULT NULL,
  `external_order_no` varchar(100) DEFAULT NULL,
  `quality_level` varchar(50) DEFAULT NULL,
  `plan_start_date` date NOT NULL,
  `plan_end_date` date NOT NULL,
  `remark` text,
  `status` varchar(30) NOT NULL DEFAULT 'draft',
  `version` int unsigned NOT NULL DEFAULT '1',
  `released_at` datetime(3) DEFAULT NULL,
  `cancelled_at` datetime(3) DEFAULT NULL,
  `closed_at` datetime(3) DEFAULT NULL,
  `cancelled_by` bigint unsigned DEFAULT NULL,
  `closed_by` bigint unsigned DEFAULT NULL,
  `cancel_reason` text,
  `close_reason` text,
  `close_type` varchar(30) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_production_work_order_no` (`work_order_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `business_number_daily_sequence` (
  `number_kind` varchar(64) NOT NULL,
  `number_date` date NOT NULL,
  `last_sequence` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`number_kind`,`number_date`),
  CONSTRAINT `chk_business_number_sequence_positive` CHECK ((`last_sequence` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `http_idempotency_records` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `scope` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `idempotency_key` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `request_fingerprint` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `actor_id` bigint unsigned NOT NULL,
  `initial_request_id` varchar(128) NOT NULL,
  `status` varchar(16) NOT NULL,
  `result_json` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_http_idempotency_scope_key` (`scope`,`idempotency_key`),
  KEY `idx_http_idempotency_expires_at` (`expires_at`),
  KEY `idx_http_idempotency_initial_request` (`initial_request_id`),
  KEY `fk_http_idempotency_actor` (`actor_id`),
  CONSTRAINT `fk_http_idempotency_actor` FOREIGN KEY (`actor_id`) REFERENCES `identity_user` (`id`),
  CONSTRAINT `chk_http_idempotency_completed` CHECK ((((`status` = _utf8mb4'completed') and (`result_json` is not null) and (`completed_at` is not null) and (`expires_at` is not null)) or ((`status` = _utf8mb4'processing') and (`result_json` is null) and (`completed_at` is null) and (`expires_at` is null)))),
  CONSTRAINT `chk_http_idempotency_status` CHECK ((`status` in (_utf8mb4'processing',_utf8mb4'completed')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
