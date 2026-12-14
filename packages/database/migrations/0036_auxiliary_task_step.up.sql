ALTER TABLE production_work_report
  ADD COLUMN auxiliary_task_step_id BIGINT UNSIGNED NULL AFTER visit_id;
