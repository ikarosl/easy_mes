ALTER TABLE `production_tracking_visit`
  ADD COLUMN `operator_id` bigint unsigned DEFAULT NULL,
  ADD COLUMN `operator_code` varchar(100) DEFAULT NULL,
  ADD COLUMN `operator_name` varchar(100) DEFAULT NULL,
  ADD COLUMN `report_leader_id` bigint unsigned DEFAULT NULL,
  ADD COLUMN `report_leader_code` varchar(100) DEFAULT NULL,
  ADD COLUMN `report_leader_name` varchar(100) DEFAULT NULL,
  ADD COLUMN `completion_kind` varchar(20) DEFAULT NULL;

-- @statement
ALTER TABLE `production_tracking_abnormality`
  ADD COLUMN `visit_id` bigint unsigned DEFAULT NULL;
