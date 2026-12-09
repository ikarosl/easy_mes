ALTER TABLE production_task_step
  ADD COLUMN process_step_id BIGINT UNSIGNED NULL AFTER route_step_id;

-- @statement
UPDATE production_task_step s
JOIN process_route_steps r ON r.id = s.route_step_id
SET s.process_step_id = r.process_step_id;

-- @statement
ALTER TABLE production_task_step
  MODIFY process_step_id BIGINT UNSIGNED NOT NULL;

-- @statement
ALTER TABLE production_auxiliary_report
  RENAME TO production_work_report,
  ADD COLUMN report_type VARCHAR(20) NOT NULL DEFAULT 'auxiliary' AFTER id,
  ADD COLUMN visit_id BIGINT UNSIGNED NULL AFTER task_id,
  ADD UNIQUE KEY uk_work_report_visit (visit_id),
  MODIFY operator_id BIGINT UNSIGNED NULL,
  MODIFY operator_code VARCHAR(100) NULL,
  MODIFY operator_name VARCHAR(100) NULL,
  MODIFY report_leader_id BIGINT UNSIGNED NULL,
  MODIFY report_leader_code VARCHAR(100) NULL,
  MODIFY report_leader_name VARCHAR(100) NULL,
  RENAME INDEX idx_auxiliary_report_task TO idx_work_report_task,
  RENAME INDEX idx_auxiliary_report_completed TO idx_work_report_completed;

-- @statement
ALTER TABLE production_work_report ALTER COLUMN report_type DROP DEFAULT;

-- @statement
INSERT INTO production_work_report (
  report_type, task_id, visit_id, process_step_id, step_code, step_name,
  operator_id, operator_code, operator_name, report_leader_id, report_leader_code, report_leader_name,
  reported_quantity, completed_by, completed_at
)
SELECT 'tracking', s.task_id, v.id, s.process_step_id, s.step_code, s.step_name,
  v.operator_id, v.operator_code, v.operator_name, v.report_leader_id, v.report_leader_code, v.report_leader_name,
  v.reported_quantity, v.completed_by, v.completed_at
FROM production_tracking_visit v
LEFT JOIN production_task_step s ON s.id = v.task_step_id
WHERE v.completed_at IS NOT NULL
ORDER BY v.id;

-- @statement
ALTER TABLE production_tracking_visit
  DROP COLUMN reported_quantity,
  DROP COLUMN report_leader_id,
  DROP COLUMN report_leader_code,
  DROP COLUMN report_leader_name,
  DROP COLUMN completed_by;
