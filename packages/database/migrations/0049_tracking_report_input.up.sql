ALTER TABLE production_work_report
  MODIFY input_quantity INT UNSIGNED NULL;

-- @statement
UPDATE production_work_report SET input_quantity = NULL
WHERE report_type = 'tracking' AND completed_at IS NULL;
