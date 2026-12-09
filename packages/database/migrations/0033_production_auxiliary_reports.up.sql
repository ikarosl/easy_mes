CREATE TABLE `production_auxiliary_report` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `task_id` bigint unsigned NOT NULL,
  `process_step_id` bigint unsigned NOT NULL,
  `step_code` varchar(100) NOT NULL,
  `step_name` varchar(100) NOT NULL,
  `operator_id` bigint unsigned NOT NULL,
  `operator_code` varchar(100) NOT NULL,
  `operator_name` varchar(100) NOT NULL,
  `report_leader_id` bigint unsigned NOT NULL,
  `report_leader_code` varchar(100) NOT NULL,
  `report_leader_name` varchar(100) NOT NULL,
  `reported_quantity` int unsigned NOT NULL,
  `completed_by` bigint unsigned NOT NULL,
  `completed_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_auxiliary_report_task` (`task_id`, `completed_at`, `id`),
  KEY `idx_auxiliary_report_completed` (`completed_at`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
