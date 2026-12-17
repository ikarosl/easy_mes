import type { TaskStepHistoryItem, TaskStepHistorySnapshot } from '@mes/contracts/production';
import {
  field,
  id,
  matches,
  positiveInteger,
  text,
  type ChangeHistoryDescription,
  type ChangeHistoryField,
} from '../../../utils/change-history';

const stepFields = {
  id: field(id),
  stepName: field(text),
  stepCode: field(text),
  stepOrder: field(positiveInteger),
  enabled: field((value) => (typeof value === 'boolean' ? String(value) : undefined)),
};

function isStepSnapshot(value: unknown): value is TaskStepHistorySnapshot {
  if (!value || typeof value !== 'object' || !('steps' in value)) return false;
  const { steps, ...task } = value;
  return (
    matches(task, { id: field(id), version: field(positiveInteger) }) &&
    Array.isArray(steps) &&
    steps.length > 0 &&
    steps.every((step) => matches(step, stepFields)) &&
    new Set(steps.map((step) => step.id)).size === steps.length &&
    new Set(steps.map((step) => step.stepOrder)).size === steps.length
  );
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
): ChangeHistoryDescription | null {
  if (
    !isStepSnapshot(before) ||
    !isStepSnapshot(after) ||
    before.id !== after.id ||
    before.steps.length !== after.steps.length
  )
    return null;
  const previous = new Map(before.steps.map((step) => [step.id, step]));
  const fields: ChangeHistoryField[] = [];
  const moves: StepMove[] = [];
  for (const step of after.steps) {
    const original = previous.get(step.id);
    if (!original || original.stepName !== step.stepName || original.stepCode !== step.stepCode)
      return null;
    if (original.enabled !== step.enabled) {
      fields.push({
        label: step.enabled ? '设为随卡' : '取消随卡',
        after: `${step.stepOrder}. ${step.stepName}（${step.stepCode}）`,
      });
    }
    if (original.stepOrder !== step.stepOrder)
      moves.push({ step, from: original.stepOrder, to: step.stepOrder });
  }
  if (!moves.length) return fields.length ? { title, fields } : null;
  const heading = fields.length ? '调整任务工序' : '调整工序顺序';
  for (const { step, from, to } of visibleMoves(moves)) {
    fields.push({
      label: `${step.stepName}（${step.stepCode}）`,
      before: `第 ${from} 位`,
      after: `第 ${to} 位`,
    });
  }
  return { title: heading, fields };
}
