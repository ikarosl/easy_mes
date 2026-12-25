import { computed, ref, watch, type Ref } from 'vue';
import type { TaskStepSopFileDto } from '../../../api/generated/api.schemas';
import { previewProductionTaskSteps } from '../../../api/generated/production-tasks';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { showTaskReadError, type ProductionTask } from './task-requests';
import { sameStepSops, sameSteps, useTaskStepDraft } from './use-task-step-draft';

export function useTaskPreparationSteps(
  task: Ref<ProductionTask | undefined>,
  routeId: Ref<string | null>,
  visible: () => boolean,
) {
  const draft = useTaskStepDraft();
  const { steps, requiredCount, edited, reset } = draft;
  const loading = ref(false);
  const failed = ref(false);
  const request = useLatestReadRequest(() => (loading.value = false));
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
      reset(data);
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
        if (saved.length) reset(saved, true);
        return;
      }
      reset(saved);
      if (id && !saved.length) void load();
    },
    { immediate: true },
  );

  watch(visible, (active) => {
    if (!active) request.invalidate();
    else if (!steps.value.length && !loading.value) void load();
  });

  function setStepSop(routeStepId: string, file: TaskStepSopFileDto | null) {
    steps.value = steps.value.map((step) =>
      step.routeStepId === routeStepId
        ? { ...step, sopFileIds: file ? [file.id] : [], sopFiles: file ? [file] : [] }
        : step,
    );
  }

  function selection() {
    if (!routeId.value) return;
    const saved = task.value?.routeId === routeId.value ? task.value.steps : [];
    if (sameSteps(steps.value, saved)) return;
    // 首次保存前还没有任务工序 ID，同名工序按各自的路线步骤区分。
    const previous = new Map(saved.map((step) => [step.routeStepId, step]));
    const stepSops = steps.value
      .filter((step) => !sameStepSops(step, previous.get(step.routeStepId)))
      .map(({ routeStepId, sopFileIds }) => ({ routeStepId, sopFileIds }));
    return { ...draft.selection(), stepSops: stepSops.length ? stepSops : undefined };
  }

  return { ...draft, invalid, loading, failed, load, selection, setStepSop };
}
