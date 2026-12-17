import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { previewProductionTaskSteps } from '../../../api/generated/production-tasks';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { showTaskReadError, type ProductionTask } from './task-requests';

type Steps = ProductionTask['steps'];

function sameSteps(left: Steps, right: Steps): boolean {
  return (
    left.length === right.length &&
    left.every(
      (step, index) =>
        step.routeStepId === right[index]?.routeStepId && step.enabled === right[index]?.enabled,
    )
  );
}

export function useTaskPreparationSteps(
  task: Ref<ProductionTask | undefined>,
  routeId: Ref<string | null>,
  visible: () => boolean,
) {
  const steps = shallowRef<Steps>([]);
  const initial = shallowRef<Steps>([]);
  const loading = ref(false);
  const failed = ref(false);
  const request = useLatestReadRequest(() => (loading.value = false));
  const edited = computed(() => !sameSteps(steps.value, initial.value));
  const requiredCount = computed(() => steps.value.filter((step) => step.enabled).length);
  const invalid = computed(() => !!routeId.value && !requiredCount.value);

  async function load() {
    const id = routeId.value;
    if (!id || !visible()) return;
    const read = request.begin(() => routeId.value === id && visible());
    failed.value = false;
    loading.value = true;
    try {
      const { data } = await previewProductionTaskSteps(id, {
        signal: read.signal,
        skipErrorHandling: true,
      });
      if (!read.isCurrent()) return;
      initial.value = steps.value = data;
    } catch (cause) {
      if (!read.isCurrent()) return;
      failed.value = true;
      showTaskReadError(cause, '工序未加载，请重试或更换工艺路线。', visible());
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  watch(
    [routeId, task],
    ([id, current], [previousId]) => {
      request.invalidate();
      failed.value = false;
      const saved = id && current?.routeId === id ? current.steps : [];
      if (id && id === previousId && edited.value) {
        if (saved.length) initial.value = saved;
        return;
      }
      initial.value = steps.value = saved;
      if (id && !saved.length) void load();
    },
    { immediate: true },
  );

  watch(visible, (active) => {
    if (!active) request.invalidate();
    else if (!steps.value.length && !loading.value) void load();
  });

  function toggle(step: Steps[number], enabled: boolean) {
    steps.value = steps.value.map((item) =>
      item.routeStepId === step.routeStepId ? { ...item, enabled } : item,
    );
  }

  function selection() {
    if (
      !routeId.value ||
      (routeId.value === task.value?.routeId && sameSteps(steps.value, task.value.steps))
    )
      return;
    return {
      orderedRouteStepIds: steps.value.map((step) => step.routeStepId),
      routeStepIds: steps.value.filter((step) => step.enabled).map((step) => step.routeStepId),
    };
  }

  function restore() {
    steps.value = initial.value;
  }

  return {
    restore,
    steps,
    requiredCount,
    edited,
    invalid,
    loading,
    failed,
    load,
    toggle,
    selection,
  };
}
