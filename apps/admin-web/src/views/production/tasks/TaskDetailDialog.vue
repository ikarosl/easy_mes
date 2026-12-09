<template>
  <RouteDialog
    :model-value="visible"
    title="任务详情"
    width="min(1160px, calc(100% - 32px))"
    body-class="detail-aside-dialog-body"
    :before-close="() => $emit('close')"
  >
    <el-alert
      v-if="failed"
      class="detail-note"
      title="任务详情未加载，请刷新详情。"
      type="error"
      :closable="false"
    />
    <el-skeleton
      v-if="!task && loading"
      :rows="7"
      animated
    />
    <DetailAsideLayout v-if="task">
      <div class="detail-toolbar">
        <div class="task-identity">
          <strong>{{ task.taskNo }}</strong>
          <el-tag :type="typeOfTask(task.taskType).type">{{
            typeOfTask(task.taskType).label
          }}</el-tag>
          <el-tag :type="taskStatusMeta(task.status).type">{{
            taskStatusMeta(task.status).label
          }}</el-tag>
        </div>
        <div class="task-actions">
          <el-button
            v-if="canTransition && primaryTaskCommand(task)"
            type="primary"
            :disabled="loading || failed"
            @click="runPrimary(task)"
            >{{ primaryLabel(task) }}</el-button
          >
          <el-button
            v-if="canUpdate && canOpenTaskEditor(task)"
            :disabled="loading || failed"
            @click="$emit('edit', task)"
            >编辑</el-button
          >
          <el-button
            v-if="task.status !== 'draft'"
            type="primary"
            plain
            :disabled="failed"
            @click="$emit('outputs', task)"
            >产出与成品入库</el-button
          >
          <el-button
            v-if="canViewTracking && task.taskType === 'mass_production' && task.status !== 'draft'"
            :disabled="loading || failed"
            @click="$emit('open-tracking', task.id)"
            >追踪卡与报工历史</el-button
          >
        </div>
      </div>

      <InlineHint
        v-if="task.status === 'draft' && task.taskType === 'mass_production'"
        class="detail-note"
      >
        下达任务时保存所选路线的启用工序与 SOP。
      </InlineHint>
      <el-descriptions
        class="task-descriptions"
        :column="2"
        border
      >
        <el-descriptions-item label="所属工单">
          <el-button
            v-if="task.workOrderId && canViewWorkOrder"
            link
            type="primary"
            @click="$emit('open-work-order', task.workOrderId)"
            >{{ task.workOrderNo }}</el-button
          >
          <span v-else>{{ task.workOrderNo || '未关联工单' }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="负责人">{{ taskOwnerName(task) }}</el-descriptions-item>
        <el-descriptions-item label="成品"
          >{{ task.productCode }} / {{ task.productName }}</el-descriptions-item
        >
        <el-descriptions-item label="计划数量">{{
          formatQuantity(task.plannedQuantity, task.unit)
        }}</el-descriptions-item>
        <el-descriptions-item label="终检产出">—</el-descriptions-item>
        <el-descriptions-item label="已入库 / 待入库">— / —</el-descriptions-item>
        <el-descriptions-item label="计划开始">{{
          task.planStartDate || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="计划结束">{{ task.planEndDate || '—' }}</el-descriptions-item>
        <el-descriptions-item label="工艺路线">{{
          task.routeCode || (task.routeId ? '已选路线' : '无路线')
        }}</el-descriptions-item>
        <el-descriptions-item label="用料情况">
          <el-button
            link
            type="primary"
            aria-label="查看任务用料需求"
            @click="$emit('materials', task)"
            >{{ taskMaterialLabel(task.materialStatus) }}</el-button
          >
        </el-descriptions-item>
        <el-descriptions-item
          label="备注"
          :span="2"
          ><span class="multiline">{{ task.remark || '—' }}</span></el-descriptions-item
        >
      </el-descriptions>

      <section
        v-if="task.steps.length"
        class="detail-section"
        aria-label="任务工序"
      >
        <h3>任务工序</h3>
        <el-table
          :data="task.steps"
          row-key="id"
          :scrollbar-tabindex="0"
          border
        >
          <el-table-column
            prop="stepOrder"
            label="顺序"
            width="56"
          />
          <el-table-column
            label="工序"
            min-width="104"
          >
            <template #default="{ row }">{{ row.stepCode }} / {{ row.stepName }}</template>
          </el-table-column>
          <el-table-column
            label="工序说明"
            min-width="100"
          >
            <template #default="{ row }"
              ><span class="multiline">{{ row.description || '—' }}</span></template
            >
          </el-table-column>
          <el-table-column
            label="SOP"
            min-width="155"
          >
            <template #default="{ row }">
              <div v-if="row.defaultSopName">默认 {{ row.defaultSopName }}</div>
              <div v-if="row.overrideSopName">覆盖 {{ row.overrideSopName }}</div>
              <span v-if="!sopName(row)">—</span>
              <div
                v-if="sopName(row)"
                class="step-file-actions"
              >
                <el-button
                  v-if="canPreviewFile(sopName(row))"
                  link
                  type="primary"
                  :loading="selectedStepId === row.id && actions.pendingAction.value === 'preview'"
                  :disabled="Boolean(actions.pendingAction.value)"
                  @click="openSop(row, 'preview')"
                  >预览当前 SOP</el-button
                >
                <el-button
                  link
                  type="primary"
                  :loading="selectedStepId === row.id && actions.pendingAction.value === 'download'"
                  :disabled="Boolean(actions.pendingAction.value)"
                  @click="openSop(row, 'download')"
                  >下载当前 SOP</el-button
                >
              </div>
            </template>
          </el-table-column>
          <el-table-column
            label="备注"
            min-width="85"
          >
            <template #default="{ row }"
              ><span class="multiline">{{ row.remark || '—' }}</span></template
            >
          </el-table-column>
        </el-table>
      </section>

      <section
        v-if="task.releasedAt || task.cancelledAt"
        class="detail-section"
        aria-label="办理记录"
      >
        <h3>办理记录</h3>
        <el-descriptions
          class="task-descriptions"
          :column="2"
          border
        >
          <template v-if="task.releasedAt">
            <el-descriptions-item label="下达人">{{
              task.releasedByName || task.releasedBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="下达时间">{{
              formatOrderTime(task.releasedAt)
            }}</el-descriptions-item>
          </template>
          <template v-if="task.startedAt">
            <el-descriptions-item label="开工人">{{
              task.startedByName || task.startedBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="开工时间">{{
              formatOrderTime(task.startedAt)
            }}</el-descriptions-item>
          </template>
          <template v-if="task.completedAt">
            <el-descriptions-item label="结束人">{{
              task.completedByName || task.completedBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="结束时间">{{
              formatOrderTime(task.completedAt)
            }}</el-descriptions-item>
            <el-descriptions-item
              v-if="task.finishMode"
              label="结束方式"
              >{{ taskFinishModeLabels[task.finishMode] }}</el-descriptions-item
            >
            <el-descriptions-item label="结束原因"
              ><span class="multiline">{{ task.finishReason || '—' }}</span></el-descriptions-item
            >
          </template>
          <template v-if="task.cancelledAt">
            <el-descriptions-item label="取消人">{{
              task.cancelledByName || task.cancelledBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="取消时间">{{
              formatOrderTime(task.cancelledAt)
            }}</el-descriptions-item>
            <el-descriptions-item
              label="取消原因"
              :span="2"
              ><span class="multiline">{{ task.cancelReason || '—' }}</span></el-descriptions-item
            >
          </template>
        </el-descriptions>
      </section>
      <AuxiliaryReportRecords
        v-if="task.status !== 'draft'"
        :scope="scope"
        :task-id="task.id"
        :visible="visible"
      />
      <template #aside>
        <ChangeHistoryTimeline
          :state="history.state.value"
          @load-earlier="history.loadEarlier"
          @retry="history.retry"
        />
      </template>
    </DetailAsideLayout>
    <template #footer>
      <el-button @click="$emit('close')">关闭</el-button>
      <el-button
        :loading="loading"
        @click="$emit('refresh')"
        >刷新详情</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { taskFinishModeLabels } from '@mes/contracts/production';
import { ref } from 'vue';
import { downloadProductionTaskStepSop } from '../../../api/generated/production-tasks';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useTechnicalFileActions } from '../../../composables/use-technical-file-actions';
import { canPreviewFile } from '../../../utils/file-preview';
import AuxiliaryReportRecords from '../tracking/AuxiliaryReportRecords.vue';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { ProductionHistory } from '../history/use-production-history';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import {
  canOpenTaskEditor,
  primaryTaskCommand,
  taskCommands,
  taskMaterialLabel,
  taskOwnerName,
  taskStatusMeta,
  typeOfTask,
  type TaskCommand,
} from './task-presentation';
import type { ProductionTask } from './task-requests';

const props = defineProps<{
  visible: boolean;
  task?: ProductionTask;
  history: ProductionHistory;
  scope: WorkOrderPageScope;
  loading: boolean;
  failed: boolean;
  canUpdate: boolean;
  canTransition: boolean;
  canViewWorkOrder: boolean;
  canViewTracking: boolean;
}>();
const emit = defineEmits<{
  close: [];
  refresh: [];
  edit: [task: ProductionTask];
  command: [task: ProductionTask, command: TaskCommand];
  outputs: [task: ProductionTask];
  materials: [task: ProductionTask];
  'open-work-order': [id: string];
  'open-tracking': [id: string];
}>();

function primaryLabel(task: ProductionTask): string {
  const command = primaryTaskCommand(task);
  return command ? taskCommands[command].label : '';
}

function runPrimary(task: ProductionTask): void {
  const command = primaryTaskCommand(task);
  if (command) emit('command', task, command);
}

type Step = ProductionTask['steps'][number];
const selectedStepId = ref<string>();
const sopName = (step: Step) => step.overrideSopName || step.defaultSopName || '';
const actions = useTechnicalFileActions(
  () => {
    const step = props.task?.steps.find(({ id }) => id === selectedStepId.value);
    return step && sopName(step) ? { id: step.id, originalName: sopName(step) } : null;
  },
  () => props.visible,
  (id, options) => downloadProductionTaskStepSop(props.task!.id, id, options),
);

function openSop(step: Step, action: 'preview' | 'download'): void {
  if (actions.pendingAction.value) return;
  selectedStepId.value = step.id;
  void actions[action]();
}
</script>

<style scoped>
.detail-toolbar,
.task-identity,
.task-actions,
.step-file-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.detail-toolbar {
  justify-content: space-between;
}
.detail-toolbar,
.detail-note {
  margin-bottom: 16px;
}
.task-identity strong {
  font-size: 16px;
}
.task-actions :deep(.el-button + .el-button),
.step-file-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.detail-section {
  margin-top: 20px;
}
.detail-section h3 {
  margin: 0 0 12px;
  font-size: 16px;
}
.task-descriptions :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.task-descriptions :deep(.el-descriptions__cell) {
  overflow-wrap: anywhere;
}
.task-descriptions :deep(.el-descriptions__label) {
  width: clamp(54px, 12cqw, 110px);
}
.task-descriptions :deep(.el-button.is-link) {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: left;
}
.multiline {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
