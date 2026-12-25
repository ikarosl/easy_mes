import { computed, shallowRef } from 'vue';
import type { ProductionTask } from './task-requests';

type Steps = ProductionTask['steps'];

export function sameStepSops(step: Steps[number], saved?: Steps[number]): boolean {
  const ids = saved?.sopFileIds ?? [];
  return step.sopFileIds.length === ids.length && step.sopFileIds.every((id, i) => id === ids[i]);
}

export function sameSteps(left: Steps, right: Steps): boolean {
  return (
    left.length === right.length &&
    left.every(
      (step, index) =>
        step.routeStepId === right[index]?.routeStepId &&
        step.enabled === right[index]?.enabled &&
        sameStepSops(step, right[index]),
    )
  );
}

export function useTaskStepDraft() {
  const steps = shallowRef<Steps>([]);
  const initial = shallowRef<Steps>([]);
  const edited = computed(() => !sameSteps(steps.value, initial.value));
  const requiredCount = computed(() => steps.value.filter((step) => step.enabled).length);

  function reset(saved: Steps, keepEdits = false) {
    const original = initial.value;
    initial.value = saved;
    if (!keepEdits) return restore();
    // 单独修改 SOP 时，不能用打开表单时的顺序和随卡设置覆盖别人已保存的调整。
    const current = new Map(saved.map((step) => [step.routeStepId, step]));
    if (
      saved.length !== steps.value.length ||
      steps.value.some((step) => !current.has(step.routeStepId))
    )
      return restore();
    const previous = new Map(original.map((step) => [step.routeStepId, step]));
    const draft = new Map(steps.value.map((step) => [step.routeStepId, step]));
    const orderChanged = saved.some(
      (step, index) => step.routeStepId !== original[index]?.routeStepId,
    );
    steps.value = (orderChanged ? saved : steps.value).map(({ routeStepId }) => {
      const step = draft.get(routeStepId)!;
      const latest = current.get(step.routeStepId)!;
      const before = previous.get(step.routeStepId);
      const files = sameStepSops(step, before) || !sameStepSops(latest, before) ? latest : step;
      return {
        ...latest,
        enabled: latest.enabled === before?.enabled ? step.enabled : latest.enabled,
        sopFileIds: files.sopFileIds,
        sopFiles: files.sopFiles,
      };
    });
  }

  function restore() {
    steps.value = initial.value;
  }

  function toggle(step: Steps[number], enabled: boolean) {
    steps.value = steps.value.map((item) =>
      item.routeStepId === step.routeStepId ? { ...item, enabled } : item,
    );
  }

  function selection() {
    return {
      orderedRouteStepIds: steps.value.map((step) => step.routeStepId),
      routeStepIds: steps.value.filter((step) => step.enabled).map((step) => step.routeStepId),
    };
  }

  return { steps, requiredCount, edited, reset, restore, toggle, selection };
}
