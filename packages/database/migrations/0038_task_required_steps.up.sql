ALTER TABLE production_task_step
  ADD COLUMN enabled TINYINT NOT NULL DEFAULT 1 AFTER step_order,
  ADD UNIQUE KEY uk_task_route_step (task_id, route_step_id);
