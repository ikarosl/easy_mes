<template>
  <RouteDialog
    :model-value="active"
    title="工艺路线详情"
    width="min(1060px, calc(100% - 32px))"
    :before-close="() => $emit('close')"
  >
    <el-descriptions
      :column="2"
      :label-width="88"
      class="route-summary"
      border
    >
      <el-descriptions-item label="路线编号">{{ row.routeCode }}</el-descriptions-item>
      <el-descriptions-item label="路线名称">{{ row.routeName }}</el-descriptions-item>
      <el-descriptions-item label="状态">{{ routeStatusLabels[row.status] }}</el-descriptions-item>
      <el-descriptions-item
        v-if="row.remark"
        label="备注"
        :span="2"
        >{{ row.remark }}</el-descriptions-item
      >
    </el-descriptions>

    <section
      class="route-detail-steps"
      aria-label="路线工序"
      :aria-busy="loading"
    >
      <h3>路线工序</h3>
      <el-skeleton
        v-if="loading"
        :rows="3"
        animated
      />
      <el-alert
        v-else-if="failed"
        type="error"
        show-icon
        :closable="false"
      >
        <template #title>
          工序明细未加载，请重试。
          <el-button
            link
            type="primary"
            @click="loadSteps"
            >重试</el-button
          >
        </template>
      </el-alert>
      <el-empty
        v-else-if="loaded && !steps.length"
        description="该路线尚未配置工序"
      />
      <div
        v-else
        class="step-card-list"
      >
        <div
          v-for="step in steps"
          :key="step.id"
          class="step-card"
        >
          <div class="step-card-header">
            <span class="step-order">{{ step.stepOrder }}</span>
            <span class="step-name">{{ step.stepName }}</span>
            <span class="step-code">{{ step.stepCode }}</span>
            <el-tag
              v-if="step.status === 0"
              size="small"
              type="info"
              effect="plain"
              >已停用</el-tag
            >
          </div>
          <p
            v-if="step.description"
            class="step-description"
          >
            {{ step.description }}
          </p>
          <p
            v-if="showProcessSop && step.sopFileName"
            class="step-description"
          >
            <span class="step-label">技术文件</span>
            <span>{{ step.sopFileName }}</span>
            <small
              v-if="step.sopFileVersionNo"
              class="step-label"
              >{{ step.sopFileVersionNo }}</small
            >
          </p>
          <p
            v-if="step.remark"
            class="step-description"
          >
            <span class="step-label">路线内备注</span>
            <span>{{ step.remark }}</span>
          </p>
        </div>
      </div>
    </section>
  </RouteDialog>
</template>

<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import type {
  ProcessRouteListItemDto,
  ProcessRouteStepDto,
} from '../../../api/generated/api.schemas';
import { listProcessRouteSteps } from '../../../api/generated/process-routes';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { routeStatusLabels, showProcessSop } from '../process-route-fields';

const props = defineProps<{ row: ProcessRouteListItemDto; active: boolean }>();
defineEmits<{ close: [] }>();
const steps = shallowRef<ProcessRouteStepDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const loaded = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));

async function loadSteps(): Promise<void> {
  if (!props.active || !reads.isActive()) return;
  const id = props.row.id;
  const { isCurrent, signal } = reads.begin(() => props.active && id === props.row.id);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await listProcessRouteSteps(id, { signal });
    if (!isCurrent()) return;
    if (!Array.isArray(data?.items)) throw new Error('Invalid process route steps');
    steps.value = [...data.items].sort((a, b) => a.stepOrder - b.stepOrder);
    loaded.value = true;
  } catch {
    if (isCurrent()) failed.value = true;
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

watch(
  () => props.active,
  (active) => {
    if (!active) reads.invalidate();
    else if (!loaded.value) void loadSteps();
  },
  { immediate: true },
);
</script>

<style scoped>
.route-summary {
  overflow-wrap: anywhere;
}
.route-summary :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.route-detail-steps {
  margin-top: 16px;
}
.route-detail-steps h3 {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}
.step-card-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 420px;
  overflow-y: auto;
}
.step-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 12px 16px;
}
.step-card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  overflow-wrap: anywhere;
}
.step-order {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--el-fill-color-light);
  font-weight: 600;
}
.step-name {
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.step-code,
.step-label {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.step-label {
  margin-right: 8px;
}
small.step-label {
  margin-left: 8px;
}
.step-description {
  margin: 8px 0 0;
  color: var(--el-text-color-regular);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
