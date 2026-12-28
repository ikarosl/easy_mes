import type { TaskStepHistoryItem } from '@mes/contracts/production';
import type { AttachmentService } from '../../../attachment/public.js';
import type { TaskStepDetail } from './production-task.repository.js';
import { sameSopFiles, type TaskStep } from '../domain/production-task.js';

export async function taskStepHistory(
  before: readonly TaskStep[],
  after: readonly TaskStepDetail[],
  attachments: AttachmentService,
) {
  // ID 只在同一道任务工序上保留。换路线后即使名称和位置都相同，也要分别记录移除和新增。
  const previous = new Map(before.map((step) => [step.id, step]));
  const changed = new Set(previous.keys());
  for (const step of after) {
    const original = previous.get(step.id);
    if (!original) {
      changed.add(step.id);
    } else if (
      original.enabled === step.enabled &&
      original.stepOrder === step.stepOrder &&
      sameSopFiles(original.sopFileIds, step.sopFileIds)
    ) {
      changed.delete(step.id);
    }
  }
  if (!changed.size) return;

  // 复用本次保存返回的文件名。只有换路线或移除文件时，才需要另外查旧资料。
  const currentIds = new Set(after.flatMap((step) => step.sopFileIds));
  const names = new Map<string, string>();
  for (const step of after) {
    for (const file of step.sopFiles) names.set(file.id, file.originalName);
  }
  const removedIds = before.flatMap((step) =>
    changed.has(step.id) ? step.sopFileIds.filter((id) => !currentIds.has(id)) : [],
  );
  if (removedIds.length) {
    const files = await attachments.getTechnicalFileNames(removedIds, 'sop');
    for (const file of files) names.set(file.id, file.originalName);
  }

  function snapshot(steps: readonly TaskStep[]): TaskStepHistoryItem[] {
    const counts = new Map<string, number>();
    for (const { stepName } of steps) counts.set(stepName, (counts.get(stepName) ?? 0) + 1);
    return steps
      .filter((step) => changed.has(step.id))
      .map(({ id, stepName, stepCode, stepOrder, enabled, sopFileIds }) => ({
        id,
        stepName,
        repeatedName: counts.get(stepName)! > 1,
        stepCode,
        stepOrder,
        enabled,
        sopFiles: sopFileIds.map((fileId) => ({
          id: fileId,
          originalName: names.get(fileId) ?? `附件 ID ${fileId}`,
        })),
      }));
  }
  return { before: snapshot(before), after: snapshot(after) };
}
