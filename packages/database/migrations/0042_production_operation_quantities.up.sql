ALTER TABLE production_work_report
  ADD COLUMN input_quantity INT UNSIGNED NULL AFTER report_leader_name,
  ADD COLUMN scrap_quantity INT UNSIGNED NOT NULL DEFAULT 0 AFTER input_quantity,
  ADD COLUMN adjustment_quantity INT NOT NULL DEFAULT 0 AFTER scrap_quantity,
  MODIFY completed_by BIGINT UNSIGNED NULL,
  MODIFY completed_at DATETIME(3) NULL;

-- @statement
ALTER TABLE production_tracking_abnormality
  ADD COLUMN work_report_id BIGINT UNSIGNED NULL AFTER visit_id,
  ADD INDEX idx_tracking_abnormality_work_report (work_report_id);

-- @statement
ALTER TABLE production_tracking_quantity_change
  DROP INDEX uk_tracking_quantity_change_abnormality,
  ADD INDEX idx_tracking_quantity_change_abnormality (abnormality_id, id);

-- @statement
INSERT INTO production_work_report (
  report_type, task_id, visit_id, process_step_id, step_code, step_name,
  operator_id, operator_code, operator_name, reported_quantity, completed_at
)
SELECT 'tracking', s.task_id, v.id, s.process_step_id, s.step_code, s.step_name,
       v.operator_id, v.operator_code, v.operator_name, c.quantity, NULL
FROM production_tracking_visit v
JOIN production_tracking_card c ON c.id = v.card_id
JOIN production_task_step s ON s.id = v.task_step_id
WHERE v.completed_at IS NULL;

-- @statement
UPDATE production_tracking_abnormality a
JOIN production_work_report r ON r.visit_id = a.visit_id
SET a.work_report_id = r.id
WHERE r.completed_at IS NULL OR a.created_at <= r.completed_at;

-- @statement
UPDATE production_work_report r
LEFT JOIN production_tracking_visit v ON v.id = r.visit_id
SET r.scrap_quantity = (
    SELECT COALESCE(SUM(a.quantity), 0) FROM production_tracking_abnormality a
    WHERE a.work_report_id = r.id AND a.resolution = 'scrap'
  ),
  r.adjustment_quantity = (
    SELECT COALESCE(SUM(CAST(q.quantity AS SIGNED) - CAST(q.previous_quantity AS SIGNED)), 0)
    FROM production_tracking_quantity_change q
    WHERE q.card_id = v.card_id AND q.scenario = 'quantity_adjustment'
      AND q.created_at >= v.arrived_at AND (v.completed_at IS NULL OR q.created_at <= v.completed_at)
  );

-- @statement
UPDATE production_work_report
SET input_quantity = CAST(reported_quantity AS SIGNED) + CAST(scrap_quantity AS SIGNED) - adjustment_quantity;

-- @statement
ALTER TABLE production_work_report
  MODIFY input_quantity INT UNSIGNED NOT NULL,
  DROP COLUMN reported_quantity,
  ADD COLUMN reported_quantity INT UNSIGNED GENERATED ALWAYS AS
    (CAST(input_quantity AS SIGNED) + adjustment_quantity - CAST(scrap_quantity AS SIGNED)) STORED AFTER adjustment_quantity;
