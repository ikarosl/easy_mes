import { computed, shallowRef } from 'vue';
import type { ProductionTask } from './task-requests';

type Steps = ProductionTask['steps'];

export function sameSteps(left: Steps, right: Steps): boolean {
  return (
    left.length === right.length &&
    left.every(
      (step, index) =>
        step.routeStepId === right[index]?.routeStepId && step.enabled === right[index]?.enabled,
    )
  );
}

export function useTaskStepDraft() {
  const steps = shallowRef<Steps>([]);
  const initial = shallowRef<Steps>([]);
  const edited = computed(() => !sameSteps(steps.value, initial.value));
  const requiredCount = computed(() => steps.value.filter((step) => step.enabled).length);

  function reset(saved: Steps, keepEdits = false) {
    initial.value = saved;
    if (!keepEdits) restore();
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
