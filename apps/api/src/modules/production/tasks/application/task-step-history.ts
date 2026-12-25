import type { TaskStepHistoryItem } from '@mes/contracts/production';
import type { AttachmentService } from '../../../attachment/public.js';
import { sameSopFiles, type TaskStep } from '../domain/production-task.js';

export async function taskStepHistory(
  before: readonly TaskStep[],
  after: readonly TaskStep[],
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

  const ids = [...before, ...after].flatMap((step) =>
    changed.has(step.id) ? step.sopFileIds : [],
  );
  const files = ids.length ? await attachments.getManyTechnicalFiles(ids) : [];
  const names = new Map(
    files.filter((file) => file.fileType === 'sop').map((file) => [file.id, file.originalName]),
  );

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
