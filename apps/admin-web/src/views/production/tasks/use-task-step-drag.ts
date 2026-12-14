import { onScopeDispose, ref } from 'vue';

export interface StepDropTarget {
  id: string;
  position: 'before' | 'after';
}

export function useTaskStepDrag(moveStep: (stepId: string, target: StepDropTarget) => void) {
  const stepList = ref<HTMLOListElement>();
  const draggingStepId = ref<string>();
  const target = ref<StepDropTarget>();
  let pointerId: number | undefined;
  let scrollFrame = 0;

  function stepItemClassName(id: string): string {
    if (id === draggingStepId.value) return 'is-dragging';
    return id === target.value?.id ? `is-drop-${target.value.position}` : '';
  }

  function startStepDrag(event: PointerEvent, stepId: string) {
    const handle = event.currentTarget;
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !(handle instanceof HTMLButtonElement) ||
      handle.disabled
    )
      return;
    handle.setPointerCapture(event.pointerId);
    pointerId = event.pointerId;
    draggingStepId.value = stepId;
  }

  function findTarget(event: PointerEvent): StepDropTarget | undefined {
    const list = stepList.value;
    // 捕获指针后，事件仍发给原手柄。按指针实际停留的位置确定插入行。
    if (!list || !list.contains(document.elementFromPoint(event.clientX, event.clientY))) return;
    let last: string | undefined;
    for (const item of list.children) {
      const id = item.querySelector<HTMLElement>('[data-step-id]')?.dataset.stepId;
      if (!id || id === draggingStepId.value) continue;
      const { top, height } = item.getBoundingClientRect();
      if (event.clientY < top + height / 2) return { id, position: 'before' };
      last = id;
    }
    if (last) return { id: last, position: 'after' };
  }

  function updateStepDrag(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    cancelAnimationFrame(scrollFrame);
    const list = stepList.value;
    target.value = findTarget(event);
    if (!list || !target.value) return;
    const { top, bottom } = list.getBoundingClientRect();
    const delta = event.clientY < top + 24 ? -8 : event.clientY > bottom - 24 ? 8 : 0;
    if (!delta) return;
    const previous = list.scrollTop;
    list.scrollTop += delta;
    if (list.scrollTop !== previous)
      scrollFrame = requestAnimationFrame(() => updateStepDrag(event));
  }

  function dropStep(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    const stepId = draggingStepId.value;
    const destination = findTarget(event);
    finishStepDrag();
    if (stepId && destination) moveStep(stepId, destination);
  }

  function finishStepDrag() {
    cancelAnimationFrame(scrollFrame);
    pointerId = undefined;
    draggingStepId.value = undefined;
    target.value = undefined;
  }

  onScopeDispose(finishStepDrag);
  return { stepList, stepItemClassName, startStepDrag, updateStepDrag, dropStep, finishStepDrag };
}
