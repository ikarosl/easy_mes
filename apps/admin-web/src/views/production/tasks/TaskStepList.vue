<template>
  <ol
    ref="stepList"
    class="step-list"
    aria-label="任务工序列表"
  >
    <li
      v-for="(step, index) in steps"
      :key="step.id"
      class="task-step-item"
      :class="stepItemClassName(step.id)"
    >
      <div class="step-item-leading">
        <button
          type="button"
          v-if="editable"
          class="step-drag-handle"
          :disabled="disabled"
          :data-step-id="step.id"
          :aria-label="stepDragLabel(step, index)"
          title="拖动调整任务工序顺序，也可使用方向键、Home 和 End"
          @pointerdown="startStepDrag($event, step.id)"
          @pointermove="updateStepDrag"
          @pointerup="dropStep"
          @pointercancel="finishStepDrag"
          @lostpointercapture="finishStepDrag"
          @keydown="handleStepKeydown($event, step.id)"
        >
          <span
            class="step-drag-dots"
            aria-hidden="true"
          ></span>
        </button>
        <span
          class="step-display-index"
          :aria-label="`显示序号 ${index + 1}`"
          >{{ index + 1 }}</span
        >
      </div>
      <div class="step-item-content">
        <div class="step-item-heading">
          <span class="step-item-name">{{ step.stepName }}</span>
          <span class="step-item-code">编码 {{ step.stepCode }}</span>
          <span
            v-if="hasCustomStepOrder"
            class="step-original-order"
            >原序号 {{ step.stepOrder }}</span
          >
          <TaskStepSop
            v-if="sopEditable || step.sopFileIds.length"
            :step="step"
            :position="index + 1"
            :active="active"
            :editable="!!sopEditable"
            :disabled="!!disabled"
            @change="emit('setSop', step.routeStepId, $event)"
            @uploading="emit('uploading', $event)"
          />
        </div>
        <div
          v-if="step.remark"
          class="step-item-details"
        >
          <span class="step-item-remark"
            ><span class="step-item-remark-label">备注</span>{{ step.remark }}</span
          >
        </div>
      </div>
      <span v-if="!editable">{{ step.enabled ? '随卡' : '不随卡' }}</span>
      <div
        v-else
        class="step-required"
      >
        <span>随卡</span>
        <el-switch
          :model-value="step.enabled"
          :disabled="disabled"
          :aria-label="`第 ${index + 1} 道工序，${step.stepName}随卡`"
          @change="toggleRequiredStep(step, $event)"
        />
      </div>
    </li>
  </ol>
  <span
    class="visually-hidden"
    role="status"
    aria-live="polite"
    >{{ stepOrderAnnouncement }}</span
  >
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import TaskStepSop from './TaskStepSop.vue';
import type { ProductionTask } from './task-requests';
import { useTaskStepDrag, type StepDropTarget } from './use-task-step-drag';

type TaskStep = ProductionTask['steps'][number];
const props = defineProps<{
  steps: ProductionTask['steps'];
  active: boolean;
  editable?: boolean;
  sopEditable?: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{
  reorder: [steps: ProductionTask['steps']];
  toggle: [step: TaskStep, enabled: boolean];
  setSop: [routeStepId: string, file: TaskStep['sopFiles'][number] | null];
  uploading: [value: boolean];
}>();

const { stepList, stepItemClassName, startStepDrag, updateStepDrag, dropStep, finishStepDrag } =
  useTaskStepDrag(moveStep);
const stepOrderAnnouncement = ref('');
const hasCustomStepOrder = computed(() =>
  props.steps.some((step, index) => (props.steps[index - 1]?.stepOrder ?? 0) > step.stepOrder),
);
watch([() => props.steps, () => props.disabled, () => props.editable], finishStepDrag);
watch(
  () => props.steps,
  (steps, previous) => {
    if (hasCustomStepOrder.value) return;
    const moved = previous.find((step, index) => step.id !== steps[index]?.id);
    stepOrderAnnouncement.value =
      moved && steps.some((step) => step.id === moved.id) ? '已恢复工序原排列。' : '';
  },
);

function toggleRequiredStep(step: TaskStep, enabled: unknown): void {
  if (!props.editable || props.disabled || typeof enabled !== 'boolean') return;
  emit('toggle', step, enabled);
}

function stepDragLabel(step: TaskStep, index: number): string {
  return `拖动 ${step.stepCode} / ${step.stepName}，当前第 ${index + 1} 位`;
}

function moveStep(stepId: string, target: StepDropTarget): boolean {
  if (!props.editable || props.disabled || stepId === target.id) return false;
  const step = props.steps.find((item) => item.id === stepId);
  if (!step) return false;
  const next = props.steps.filter((item) => item.id !== stepId);
  const targetIndex = next.findIndex((item) => item.id === target.id);
  if (targetIndex < 0) return false;
  const index = targetIndex + (target.position === 'after' ? 1 : 0);
  if (props.steps[index]?.id === stepId) return false;
  next.splice(index, 0, step);
  emit('reorder', next);
  stepOrderAnnouncement.value = `已将 ${step.stepCode} / ${step.stepName} 移到第 ${index + 1} 位。`;
  return true;
}

function focusStepHandle(stepId: string): void {
  void nextTick(() => {
    const handle = Array.from(
      stepList.value?.querySelectorAll<HTMLElement>('[data-step-id]') ?? [],
    ).find((element) => element.dataset.stepId === stepId);
    handle?.focus();
  });
}

function handleStepKeydown(event: KeyboardEvent, stepId: string): void {
  const index = props.steps.findIndex((item) => item.id === stepId);
  if (index < 0) return;
  let target: StepDropTarget;
  if (event.key === 'ArrowUp') {
    target = { id: props.steps[index - 1]?.id ?? stepId, position: 'before' };
  } else if (event.key === 'ArrowDown') {
    target = { id: props.steps[index + 1]?.id ?? stepId, position: 'after' };
  } else if (event.key === 'Home') {
    target = { id: props.steps[0]?.id ?? stepId, position: 'before' };
  } else if (event.key === 'End') {
    target = { id: props.steps.at(-1)?.id ?? stepId, position: 'after' };
  } else {
    return;
  }
  event.preventDefault();
  if (moveStep(stepId, target)) focusStepHandle(stepId);
}
</script>

<style scoped>
.step-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-block-size: var(--task-step-list-max-height, min(46dvh, 400px));
  margin: 0;
  padding: 6px 4px 6px 2px;
  overflow-y: auto;
  list-style: none;
  container-type: inline-size;
}
.task-step-item {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.step-item-leading,
.step-item-heading,
.step-item-details,
.step-required {
  display: flex;
  align-items: center;
}
.step-item-leading {
  gap: 4px;
}
.step-drag-handle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.step-drag-dots {
  width: 12px;
  height: 18px;
  background-image: radial-gradient(circle, currentColor 1.5px, transparent 1.7px);
  background-size: 6px 6px;
}
.step-drag-handle:disabled {
  cursor: not-allowed;
}
.step-drag-handle:not(:disabled):hover {
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
}
.step-drag-handle:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.step-drag-handle:active {
  cursor: grabbing;
}
.step-display-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.step-item-content {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.step-item-heading,
.step-item-details {
  flex-wrap: wrap;
  gap: 4px 10px;
}
.step-item-name {
  color: var(--el-text-color-primary);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.step-item-code,
.step-item-details,
.step-required {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.step-item-code,
.step-original-order {
  overflow-wrap: anywhere;
}
.step-item-remark {
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.step-item-remark-label {
  margin-right: 4px;
}
.step-required {
  flex: none;
  gap: 8px;
  white-space: nowrap;
}
.task-step-item.is-dragging {
  border-style: dashed;
  opacity: 0.55;
}
.task-step-item.is-drop-before,
.task-step-item.is-drop-after {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
}
.task-step-item.is-drop-before::before,
.task-step-item.is-drop-after::after {
  position: absolute;
  right: 8px;
  left: 8px;
  height: 3px;
  border-radius: 2px;
  background: var(--el-color-primary);
  content: '';
}
.task-step-item.is-drop-before::before {
  top: -6px;
}
.task-step-item.is-drop-after::after {
  bottom: -6px;
}
@container (max-width: 420px) {
  .task-step-item {
    gap: 8px;
    padding: 8px;
  }
  .step-display-index {
    min-width: 24px;
    height: 24px;
    padding: 0 4px;
  }
  .step-required {
    gap: 4px;
  }
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
</style>
