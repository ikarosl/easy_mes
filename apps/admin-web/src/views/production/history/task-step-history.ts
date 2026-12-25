import type { TaskStepHistoryItem } from '@mes/contracts/production';
import {
  field,
  id,
  matches,
  positiveInteger,
  text,
  type ChangeHistoryField,
} from '../../../utils/change-history';

type SopFile = TaskStepHistoryItem['sopFiles'][number];
const fileFields = { id: field(id), originalName: field(text) };
const flag = field((value) => (typeof value === 'boolean' ? String(value) : undefined));
const stepFields = {
  id: field(id),
  stepName: field(text),
  repeatedName: flag,
  stepCode: field(text),
  stepOrder: field(positiveInteger),
  enabled: flag,
  sopFiles: field((files) =>
    Array.isArray(files) &&
    files.every((file) => matches(file, fileFields)) &&
    new Set(files.map((file) => file.id)).size === files.length
      ? String(files.length)
      : undefined,
  ),
};

function isStepList(steps: unknown): steps is TaskStepHistoryItem[] {
  return (
    Array.isArray(steps) &&
    steps.every((step) => matches(step, stepFields)) &&
    new Set(steps.map((step) => step.id)).size === steps.length &&
    new Set(steps.map((step) => step.stepOrder)).size === steps.length
  );
}

function stepLabel(step: TaskStepHistoryItem): string {
  return step.repeatedName ? `${step.stepName} 第${step.stepOrder}位` : step.stepName;
}

function trackingLabel(step: TaskStepHistoryItem): string {
  return step.enabled ? '随卡' : '不随卡';
}

function fileNames(files: SopFile[], all = files): string {
  return files
    .map(({ id, originalName }) =>
      all.some((other) => other.originalName === originalName && other.id !== id)
        ? `${originalName}（ID ${id}）`
        : originalName,
    )
    .join('、');
}

function stepSummary(step: TaskStepHistoryItem): string {
  const parts = [stepLabel(step), trackingLabel(step)];
  if (step.sopFiles.length) parts.push(`SOP ${fileNames(step.sopFiles)}`);
  return parts.join(' · ');
}

function sopChange(
  label: string,
  before: SopFile[],
  after: SopFile[],
): ChangeHistoryField | undefined {
  const oldIds = new Set(before.map((file) => file.id));
  const newIds = new Set(after.map((file) => file.id));
  const removed = before.filter((file) => !newIds.has(file.id));
  const added = after.filter((file) => !oldIds.has(file.id));
  const all = [...before, ...after];
  const keptBefore = before.filter((file) => newIds.has(file.id));
  const keptAfter = after.filter((file) => oldIds.has(file.id));
  if (keptBefore.some((file, index) => file.id !== keptAfter[index].id))
    return {
      label: `${label} SOP 顺序`,
      before: fileNames(before, all),
      after: fileNames(after, all),
    };
  if (removed.length && added.length)
    return { label: `${label} SOP`, before: fileNames(removed, all), after: fileNames(added, all) };
  if (removed.length) return { label, after: `移除 SOP ${fileNames(removed, all)}` };
  if (added.length) return { label, after: `添加 SOP ${fileNames(added, all)}` };
}

interface StepMove {
  step: TaskStepHistoryItem;
  from: number;
  to: number;
}

function visibleMoves(moves: StepMove[]): StepMove[] {
  // 一道工序跨过数行时，其余各行依次让出一位。互换两行或多处重排时逐行列出。
  if (moves.length < 3) return moves;
  const moved = moves.find(({ from, to }) => Math.abs(to - from) === moves.length - 1);
  if (!moved) return moves;
  const direction = Math.sign(moved.to - moved.from);
  const shifted = moves.every(
    (item) =>
      item === moved ||
      (item.from - item.to === direction &&
        item.from >= Math.min(moved.from, moved.to) &&
        item.from <= Math.max(moved.from, moved.to)),
  );
  return shifted ? [moved] : moves;
}

export function describeTaskStepChange(
  title: string,
  before: unknown,
  after: unknown,
): { title: string; fields: ChangeHistoryField[] } | null {
  if (!isStepList(before) || !isStepList(after)) return null;
  const previous = new Map(before.map((step) => [step.id, step]));
  const current = new Set(after.map((step) => step.id));
  const fields: ChangeHistoryField[] = [];
  const moves: StepMove[] = [];
  for (const step of before) {
    if (!current.has(step.id)) fields.push({ label: '移除工序', before: stepSummary(step) });
  }
  for (const step of after) {
    const original = previous.get(step.id);
    if (!original) {
      fields.push({ label: '新增工序', after: stepSummary(step) });
      continue;
    }
    if (original.stepName !== step.stepName || original.stepCode !== step.stepCode) return null;
    const label = stepLabel(step);
    if (original.enabled !== step.enabled) {
      fields.push({
        label,
        before: trackingLabel(original),
        after: trackingLabel(step),
      });
    }
    const sop = sopChange(label, original.sopFiles, step.sopFiles);
    if (sop) fields.push(sop);
    if (original.stepOrder !== step.stepOrder)
      moves.push({ step, from: original.stepOrder, to: step.stepOrder });
  }
  if (!moves.length) return fields.length ? { title, fields } : null;
  const heading = fields.length ? '调整任务工序' : '调整工序顺序';
  for (const { step, from, to } of visibleMoves(moves)) {
    fields.push({
      label: step.stepName,
      before: `第 ${from} 位`,
      after: `第 ${to} 位`,
    });
  }
  return { title: heading, fields };
}
