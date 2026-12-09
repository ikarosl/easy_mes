ALTER TABLE `process_steps` ADD COLUMN `step_type` varchar(20) NOT NULL DEFAULT 'regular' AFTER `step_name`;
