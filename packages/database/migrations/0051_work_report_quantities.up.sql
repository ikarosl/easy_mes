-- 保留已确认的报工量和报废量。待报工作业仍在完成时保存投入量。
UPDATE production_work_report
SET input_quantity = reported_quantity + scrap_quantity, adjustment_quantity = 0
WHERE report_type = 'tracking' AND completed_at IS NOT NULL AND adjustment_quantity <> 0;

-- @statement
ALTER TABLE production_work_report
  DROP COLUMN reported_quantity,
  DROP COLUMN adjustment_quantity,
  ADD COLUMN reported_quantity INT UNSIGNED GENERATED ALWAYS AS
    (CAST(input_quantity AS SIGNED) - CAST(scrap_quantity AS SIGNED)) STORED AFTER scrap_quantity;
