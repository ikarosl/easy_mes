/** 追踪卡列表、产出候选和确认都按当前任务的必做工序检查同一张流转中的卡。 */
export const cardReadyForOutputSql = `c.status = 'in_progress' AND NOT EXISTS (
    SELECT 1 FROM production_task_step required_step
    WHERE required_step.task_id = c.task_id AND required_step.enabled = 1 AND NOT EXISTS (
      SELECT 1 FROM production_tracking_visit done
      WHERE done.card_id = c.id AND done.task_step_id = required_step.id AND done.completion_kind = 'reported'
    )
  ) AND NOT EXISTS (
    SELECT 1 FROM production_tracking_visit pending
    WHERE pending.card_id = c.id AND pending.completed_at IS NULL
  )`;
