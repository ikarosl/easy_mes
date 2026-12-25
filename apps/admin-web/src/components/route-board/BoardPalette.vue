<template>
  <div class="palette">
    <div class="heading">
      <strong>添加工序</strong>
      <el-button
        v-if="canRead"
        :icon="Refresh"
        :loading="loading"
        aria-label="刷新工序"
        title="刷新工序"
        text
        circle
        size="small"
        @click="load"
      />
    </div>
    <el-input
      v-model="keyword"
      clearable
      :prefix-icon="Search"
      placeholder="工序名称或编码"
      aria-label="搜索工序"
    />
    <p
      v-if="failed"
      class="fail"
    >
      工序未加载，请刷新工序。
    </p>
    <p v-else-if="!canRead">可从当前路线选取工序。</p>
    <p v-else>拖到画板，或点击添加。</p>
    <div class="options">
      <button
        v-for="step in filtered"
        :key="step.key"
        type="button"
        class="option"
        draggable="true"
        :title="step.stepName"
        @click="emit('add', step)"
        @dragstart="start($event, step)"
        @dragend="emit('drag', undefined)"
      >
        <el-icon class="grip"><Rank /></el-icon>
        <span
          >{{ step.stepName }}<small v-if="step.stepCode">{{ step.stepCode }}</small></span
        >
        <el-icon><Plus /></el-icon>
      </button>
      <p v-if="!filtered.length && !loading">{{ keyword ? '没有匹配的工序' : '暂无可选工序' }}</p>
    </div>
  </div>
</template>
<script setup lang="ts">
import { Plus, Rank, Refresh, Search } from '@element-plus/icons-vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { listProcessStepOptions } from '../../api/generated/process-steps';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import type { BoardStep } from './route-board';

const props = defineProps<{ active: boolean; steps: BoardStep[] }>();
const emit = defineEmits<{ add: [step: BoardStep]; drag: [step?: BoardStep] }>();
const auth = useAuthStore();
const canRead = computed(
  () => auth.hasPermission('product:processes:view') || auth.hasPermission('product:routes:view'),
);
const keyword = ref('');
const options = shallowRef<BoardStep[]>();
const filtered = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return (options.value ?? props.steps).filter((s) =>
    (s.stepCode + ' ' + s.stepName).toLowerCase().includes(term),
  );
});
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
async function load() {
  if (!canRead.value || !props.active || loading.value) return;
  const read = reads.begin(() => props.active);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await listProcessStepOptions({ signal: read.signal, skipErrorHandling: true });
    if (read.isCurrent())
      options.value = data.map((item) => ({
        key: item.id,
        stepName: item.stepName,
        stepCode: item.stepCode,
        required: true,
        remark: '',
        sopFileName: item.sopFileName,
        sopFileVersionNo: item.sopFileVersionNo,
      }));
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}
watch(
  () => props.active,
  (active) => {
    if (!active) reads.invalidate();
    else if (!options.value) void load();
  },
  { immediate: true },
);

function start(event: DragEvent, step: BoardStep) {
  if (!event.dataTransfer) return;
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData('text/plain', step.stepName);
  emit('drag', step);
}
</script>
<style scoped>
.palette {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}
.heading,
.option {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.heading {
  margin-bottom: 12px;
  min-height: 24px;
}
.heading strong {
  font-size: 15px;
  color: #243852;
}
p {
  margin: 10px 0;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}
.fail {
  color: var(--el-color-danger);
}
.options {
  overflow: auto;
  flex: 1;
  min-height: 0;
}
.option {
  width: 100%;
  gap: 8px;
  text-align: left;
  font: inherit;
  cursor: grab;
  padding: 10px 8px;
  color: #266db9;
  background: white;
  border-radius: 6px;
  border: 1px solid #dce4ee;
  margin-bottom: 8px;
}
.option span {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  color: #263957;
}
.option small {
  display: block;
  font-size: 12px;
  color: #6b798f;
  margin-top: 3px;
}
.option:hover {
  background: #f2f7ff;
  border-color: var(--el-color-primary-light-5);
}
.grip {
  color: #899ab4;
}
</style>
