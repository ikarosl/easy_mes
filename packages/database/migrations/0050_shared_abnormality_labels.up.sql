ALTER TABLE production_tracking_abnormality_label
  DROP INDEX uk_tracking_label_scope_hash,
  DROP INDEX idx_tracking_label_scope,
  DROP COLUMN scope_key,
  DROP COLUMN process_step_id,
  ADD UNIQUE KEY uk_tracking_label_hash (label_hash);

-- @statement
ALTER TABLE production_tracking_abnormality
  DROP COLUMN related_task_step_id;
