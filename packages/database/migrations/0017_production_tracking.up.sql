CREATE TABLE `production_tracking_card` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `task_id` bigint unsigned NOT NULL,
  `card_no` varchar(150) NOT NULL,
  `quantity` int unsigned NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'unused',
  `current_task_step_id` bigint unsigned DEFAULT NULL,
  `personnel_id` bigint unsigned NOT NULL,
  `personnel_code` varchar(100) NOT NULL,
  `personnel_name` varchar(100) NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `remark` text,
  `void_reason` text,
  `voided_at` datetime(3) DEFAULT NULL,
  `voided_by` bigint unsigned DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tracking_card_no` (`card_no`),
  KEY `idx_tracking_card_task` (`task_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_card_sequence` (
  `task_id` bigint unsigned NOT NULL,
  `last_sequence` bigint unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_visit` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `card_id` bigint unsigned NOT NULL,
  `task_step_id` bigint unsigned NOT NULL,
  `personnel_id` bigint unsigned NOT NULL,
  `personnel_code` varchar(100) NOT NULL,
  `personnel_name` varchar(100) NOT NULL,
  `arrived_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `arrived_by` bigint unsigned NOT NULL,
  `completed_at` datetime(3) DEFAULT NULL,
  `completed_by` bigint unsigned DEFAULT NULL,
  `reported_quantity` int unsigned DEFAULT NULL,
  `reported_unit` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tracking_visit_card_step` (`card_id`,`task_step_id`),
  KEY `idx_tracking_visit_completed` (`completed_at`,`id`),
  KEY `idx_tracking_visit_step` (`task_step_id`,`completed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_item_mark` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `card_id` bigint unsigned NOT NULL,
  `mark_code` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `active_code` varchar(32) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `personnel_id` bigint unsigned NOT NULL,
  `personnel_code` varchar(100) NOT NULL,
  `personnel_name` varchar(100) NOT NULL,
  `bound_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `bound_by` bigint unsigned NOT NULL,
  `unbound_at` datetime(3) DEFAULT NULL,
  `unbound_by` bigint unsigned DEFAULT NULL,
  `unbind_reason` text,
  `version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tracking_item_mark_active_code` (`active_code`),
  KEY `idx_tracking_item_mark_card` (`card_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_abnormality` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `card_id` bigint unsigned NOT NULL,
  `task_step_id` bigint unsigned DEFAULT NULL,
  `related_task_step_id` bigint unsigned DEFAULT NULL,
  `resolution` varchar(20) NOT NULL,
  `quantity` int unsigned NOT NULL,
  `personnel_id` bigint unsigned NOT NULL,
  `personnel_code` varchar(100) NOT NULL,
  `personnel_name` varchar(100) NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_tracking_abnormality_card` (`card_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_abnormality_label` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `process_step_id` bigint unsigned DEFAULT NULL,
  `scope_key` bigint unsigned GENERATED ALWAYS AS (coalesce(`process_step_id`,0)) STORED,
  `label` text NOT NULL,
  `label_hash` binary(32) NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tracking_label_scope_hash` (`scope_key`,`label_hash`),
  KEY `idx_tracking_label_scope` (`scope_key`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_abnormality_label_assignment` (
  `abnormality_id` bigint unsigned NOT NULL,
  `label_id` bigint unsigned NOT NULL,
  `label_order` int unsigned NOT NULL,
  PRIMARY KEY (`abnormality_id`,`label_id`),
  UNIQUE KEY `uk_tracking_label_assignment_order` (`abnormality_id`,`label_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_scrap_item_mark` (
  `abnormality_id` bigint unsigned NOT NULL,
  `item_mark_id` bigint unsigned NOT NULL,
  `mark_code_snapshot` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`abnormality_id`,`item_mark_id`),
  UNIQUE KEY `uk_tracking_scrap_item_mark` (`item_mark_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `production_tracking_quantity_change` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `card_id` bigint unsigned NOT NULL,
  `abnormality_id` bigint unsigned DEFAULT NULL,
  `scenario` varchar(24) NOT NULL,
  `previous_quantity` int unsigned NOT NULL,
  `quantity` int unsigned NOT NULL,
  `reason` text,
  `personnel_id` bigint unsigned NOT NULL,
  `personnel_code` varchar(100) NOT NULL,
  `personnel_name` varchar(100) NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tracking_quantity_change_abnormality` (`abnormality_id`),
  KEY `idx_tracking_quantity_change_card` (`card_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
