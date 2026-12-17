<template>
  <TaskMutationDialog
    :visible="visible"
    :title="title"
    :confirm-label="mode === 'list' ? undefined : title"
    width="min(1040px, calc(100% - 32px))"
    :submitting="submitting"
    :failure="submissionFailure"
    :retryable="submission.retryable.value"
    :dirty="dirty"
    :danger="mode === 'close'"
    :disabled="!canSubmit"
    @close="goBack"
    @confirm="save"
    @retry="retry"
  >
    <div class="demand-heading">
      <div class="identity">
        <strong>{{ task.taskNo }}</strong>
        <span>{{ taskInfo.productCode }} / {{ taskInfo.productName }}</span>
      </div>
      <div
        v-if="mode === 'list'"
        class="actions"
      >
        <el-button
          v-if="canWrite && !initialConfirmed"
          @click="openAction('initial')"
          >确认初始需求</el-button
        >
        <el-button
          v-if="canWrite"
          type="primary"
          @click="openAction('manual')"
          >人工追加需求</el-button
        >
      </div>
    </div>

    <template v-if="mode === 'list'">
      <el-alert
        v-if="listFailed"
        class="message"
        title="任务用料需求未加载，请刷新用料需求。"
        type="error"
        :closable="false"
        show-icon
      />
      <el-table
        v-loading="listLoading"
        :data="pageData?.items ?? []"
        :empty-text="listFailed ? '用料需求未加载' : '暂无用料需求'"
        row-key="id"
        max-height="53vh"
        :scrollbar-tabindex="0"
      >
        <el-table-column
          label="物料"
          min-width="160"
        >
          <template #default="{ row }">
            <strong>{{ row.materialCode }}</strong>
            <div class="secondary">{{ row.materialName }}</div>
          </template>
        </el-table-column>
        <el-table-column
          label="来源"
          width="160"
        >
          <template #default="{ row }">
            <div>
              {{ materialRequestKindLabels[row.requestKind as MaterialRequestKind] }}
              <span class="secondary">#{{ row.requestId }}</span>
            </div>
            <div class="secondary">{{ formatOrderTime(row.createdAt) }}</div>
          </template>
        </el-table-column>
        <el-table-column
          prop="unit"
          label="单位"
          width="75"
        />
        <el-table-column
          prop="requestedQuantity"
          label="需求量"
          width="90"
          align="right"
        />
        <el-table-column
          prop="issuedQuantity"
          label="已领"
          width="82"
          align="right"
        />
        <el-table-column
          prop="outstandingQuantity"
          label="剩余"
          width="82"
          align="right"
        />
        <el-table-column
          prop="closedQuantity"
          label="已关闭"
          width="90"
          align="right"
        />
        <el-table-column
          label="状态"
          min-width="134"
        >
          <template #default="{ row }">
            {{ materialDemandStatusLabels[row.status as MaterialDemandStatus] }}
            <div
              v-if="row.retainedForWorkOrderId"
              class="secondary"
            >
              保留给原工单备料
            </div>
          </template>
        </el-table-column>
        <el-table-column
          prop="reason"
          label="追加原因"
          min-width="115"
          show-overflow-tooltip
        />
        <el-table-column
          v-if="canWrite"
          label="操作"
          width="196"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              v-if="row.productId === taskInfo.productId"
              link
              type="primary"
              :disabled="listLoading || listFailed"
              @click="openAction('manual', row)"
              >按此物料追加</el-button
            >
            <el-button
              v-if="row.status === 'open' && row.outstandingQuantity > 0"
              link
              type="danger"
              :disabled="listLoading || listFailed"
              @click="openClose(row)"
              >关闭剩余</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        :total="pageData?.total"
        :current-page="page"
        :page-size="pageSize"
        :disabled="listLoading"
        compact
        @update:page-size="changePageSize"
        @page-change="changePage"
      />
    </template>

    <div
      v-else
      v-loading="actionLoading"
      class="action-body"
    >
      <el-alert
        v-if="actionReadError || blockedReason"
        :title="actionReadError || blockedReason"
        :type="actionReadError ? 'error' : 'warning'"
        class="message"
        :closable="false"
        show-icon
      />
      <InlineHint
        v-if="taskInfo.productId !== task.productId"
        tone="warning"
        class="message"
      >
        任务成品已从 {{ task.productCode }} 更正为 {{ taskInfo.productCode }}，请核对本次需求。
      </InlineHint>
      <template v-if="mode === 'initial' && basis?.lines.length && !basis.initialConfirmed">
        <InlineHint class="message">
          任务计划量为
          {{
            formatQuantity(basis.plannedQuantity, taskInfo.unit)
          }}。初始需求按当前成品物料清单的单耗计算，确认后只能人工追加或关闭剩余需求。
        </InlineHint>
        <el-table
          :data="basis.lines"
          row-key="materialId"
          max-height="50vh"
        >
          <el-table-column
            prop="materialCode"
            label="物料编码"
            min-width="180"
          />
          <el-table-column
            prop="materialName"
            label="物料名称"
            min-width="150"
          />
          <el-table-column
            prop="unit"
            label="单位"
            width="84"
          />
          <el-table-column
            prop="quantityPerUnit"
            label="单耗"
            min-width="100"
            align="right"
          />
          <el-table-column
            label="需求量"
            min-width="140"
            align="right"
          >
            <template #default="{ row }">
              {{ formatAmount(row.requiredQuantity) }}
            </template>
          </el-table-column>
          <el-table-column
            v-if="initialError"
            label="核对结果"
            min-width="160"
          >
            <template #default="{ row }">
              <el-text
                v-if="!row.selectable"
                type="danger"
                >物料或直属分类已停用</el-text
              >
              <el-text
                v-else-if="exceedsLimit(row.requiredQuantity)"
                type="danger"
                >需求量超出上限</el-text
              >
              <span v-else>—</span>
            </template>
          </el-table-column>
        </el-table>
      </template>
      <template v-else-if="mode === 'manual' && manualReady">
        <InlineHint
          v-if="repeatFrom && !repeatMaterial"
          tone="warning"
          class="message"
          >物料 {{ repeatFrom.materialCode }} 当前不可选，请改选其他物料。</InlineHint
        >
        <TaskMaterialRequestEditor
          key="manual"
          ref="editor"
          :task-id="task.id"
          :repeat-material="repeatMaterial"
          :visible="visible"
          :disabled="actionLocked"
        />
      </template>
      <template v-else-if="mode === 'close' && closeLine">
        <InlineHint
          tone="warning"
          class="message"
        >
          确认后关闭 {{ closeLine.materialCode }} 的剩余需求
          {{ formatQuantity(closeLine.outstandingQuantity, closeLine.unit) }}。
        </InlineHint>
        <el-form
          label-position="top"
          :disabled="actionLocked"
          @submit.prevent="save"
        >
          <el-form-item
            label="关闭原因"
            :error="closeReasonError"
            required
          >
            <el-input
              v-model="closeReason"
              type="textarea"
              :rows="3"
              :maxlength="workOrderMaxLength.reason"
              show-word-limit
              @input="closeReasonError = ''"
            />
          </el-form-item>
        </el-form>
      </template>
    </div>
    <template #recovery>
      <el-button
        v-if="mode === 'list'"
        :loading="listLoading"
        @click="loadList"
        >刷新用料需求</el-button
      >
      <el-button
        v-else-if="
          actionReadError || submission.failure.value || (mode === 'initial' && blockedReason)
        "
        :loading="actionLoading"
        :disabled="submitting"
        @click="refreshAction"
        >刷新办理依据</el-button
      >
    </template>
  </TaskMutationDialog>
</template>

<script setup lang="ts">
import {
  materialRequestKindLabels,
  workOrderMaxLength,
  workOrderQuantityMax,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type {
  MaterialDemandStatus,
  MaterialRequestKind,
  TaskMaterialCloseResultDto,
  TaskMaterialDemandLineDto,
  TaskMaterialDemandPageDto,
  TaskMaterialPreviewDto,
  TaskMaterialRequestResultDto,
  TaskMaterialOptionDto,
} from '../../../api/generated/api.schemas';
import {
  addTaskMaterialDemands,
  closeTaskMaterialDemand,
  confirmTaskInitialMaterials,
  previewTaskInitialMaterials,
} from '../../../api/generated/production-tasks';
import { ApiRequestError, getRequestError } from '../../../api/http';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useIdempotentSubmission } from '../../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { RouteMessageBox } from '../../../utils/route-message-box';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TaskMaterialRequestEditor from './TaskMaterialRequestEditor.vue';
import TaskMutationDialog from './TaskMutationDialog.vue';
import {
  canWriteTaskMaterials,
  materialDemandStatusLabels,
  readOpenDemands,
  readRepeatMaterial,
  readTaskMaterialPage,
} from './task-material-demand';
import { readProductionTask, type ProductionTask, type ProductionTaskItem } from './task-requests';

const props = defineProps<{
  task: ProductionTaskItem;
  visible: boolean;
  canUpdate: boolean;
  scope: WorkOrderPageScope;
}>();
const emit = defineEmits<{ close: []; changed: [] }>();
type Mode = 'list' | 'initial' | 'manual' | 'close';
const labels = {
  list: '任务用料需求',
  initial: '确认初始需求',
  manual: '人工追加需求',
  close: '关闭剩余',
} as const;

const mode = ref<Mode>('list');
const title = computed(() => labels[mode.value]);
const active = () => props.visible && props.scope.isCurrent();
const page = ref(1);
const pageSize = ref(10);
const pageData = shallowRef<TaskMaterialDemandPageDto>();
const listLoading = ref(false);
const listFailed = ref(false);
const listReads = useLatestReadRequest(() => (listLoading.value = false));
const listStale = ref(true);
const initialConfirmed = ref(false);
const basis = shallowRef<TaskMaterialPreviewDto>();
const editTask = shallowRef<ProductionTask>();
const taskInfo = computed(() => editTask.value ?? props.task);
const manualReady = ref(false);
const repeatFrom = shallowRef<TaskMaterialDemandLineDto>();
const repeatMaterial = shallowRef<TaskMaterialOptionDto>();
const closeLine = shallowRef<TaskMaterialDemandLineDto>();
const closeReason = ref('');
const closeReasonError = ref('');
const editor = useTemplateRef<InstanceType<typeof TaskMaterialRequestEditor>>('editor');
const numberFormatter = new Intl.NumberFormat('zh-CN');
const actionLoading = ref(false);
const actionPending = ref(false);
const actionReadError = ref('');
const actionReads = useLatestReadRequest(() => (actionLoading.value = false));
const refreshingDraft = ref(false);
const submission = useIdempotentSubmission<
  TaskMaterialRequestResultDto | TaskMaterialCloseResultDto
>(
  { isCurrent: props.scope.isCurrent, isActive: active },
  (result) =>
    mode.value === 'close'
      ? 'demandId' in result && result.demandId === closeLine.value?.id
      : 'requestId' in result && typeof result.requestId === 'string' && Boolean(result.requestId),
  'transport',
);
const { submitting, conflict, unconfirmed } = submission;
const submissionFailure = computed(() =>
  submission.failure.value
    ? {
        kind: unconfirmed.value ? 'unconfirmed' : conflict.value ? 'conflict' : 'rejected',
        message: submission.failure.value,
      }
    : undefined,
);
const hasDraft = computed(() => !!editor.value?.dirty || !!closeReason.value.trim());
const dirty = computed(() => mode.value !== 'list' && (hasDraft.value || unconfirmed.value));
defineExpose({ dirty, submitting });

const canWrite = computed(
  () =>
    props.canUpdate &&
    canWriteTaskMaterials(
      mode.value === 'initial'
        ? (basis.value?.status ?? taskInfo.value.status)
        : taskInfo.value.status,
    ),
);
function formatAmount(quantity: string): string {
  return numberFormatter.format(BigInt(quantity));
}

function exceedsLimit(quantity: string): boolean {
  return BigInt(quantity) > BigInt(workOrderQuantityMax);
}
const initialError = computed(() => {
  const lines = basis.value?.lines;
  if (lines?.some((line) => !line.selectable)) return '物料或直属分类已停用，请核对成品物料清单。';
  if (lines?.some((line) => exceedsLimit(line.requiredQuantity)))
    return '单行需求量超过 99,999,999，请核对计划量和单耗。';
  return '';
});
const blockedReason = computed(() => {
  if (!canWrite.value) return '已下达或正在执行的任务可以办理用料需求。';
  if (mode.value === 'initial') {
    if (basis.value?.initialConfirmed) return '任务已确认初始需求，缺料时可人工追加。';
    if (basis.value && !basis.value.lines.length) return '当前成品没有可带出的物料清单。';
    return initialError.value;
  }
  if (mode.value === 'close' && !closeLine.value) return '当前需求已关闭或领齐。';
  return '';
});
const actionLocked = computed(
  () =>
    submitting.value ||
    actionPending.value ||
    refreshingDraft.value ||
    conflict.value ||
    unconfirmed.value ||
    Boolean(blockedReason.value || actionReadError.value),
);
const canSubmit = computed(() => {
  if (actionLocked.value) return false;
  if (mode.value === 'initial') return basis.value?.productBomVersion != null;
  if (mode.value === 'manual') return Boolean(editor.value && editTask.value);
  return mode.value === 'close' && Boolean(closeLine.value);
});

async function loadList(): Promise<void> {
  if (!active() || !listReads.isActive()) return;
  const read = listReads.begin(active);
  listLoading.value = true;
  listFailed.value = false;
  listStale.value = true;
  try {
    const data = await readTaskMaterialPage(props.task.id, page.value, pageSize.value, read.signal);
    if (!read.isCurrent()) return;
    pageData.value = data;
    initialConfirmed.value ||= data.items.some((row) => row.requestKind === 'initial');
    listStale.value = false;
  } catch {
    if (read.isCurrent()) {
      listFailed.value = true;
    }
  } finally {
    if (read.isCurrent()) listLoading.value = false;
  }
}

function changePage(next: number): void {
  page.value = next;
  void loadList();
}

function changePageSize(size: number): void {
  if (pageSize.value === size) return;
  pageSize.value = size;
  changePage(1);
}

function openAction(next: 'initial' | 'manual', previousDemand?: TaskMaterialDemandLineDto): void {
  if (!active() || !canWrite.value) return;
  manualReady.value = false;
  basis.value = undefined;
  repeatFrom.value = previousDemand;
  repeatMaterial.value = undefined;
  mode.value = next;
  void loadAction();
}

function openClose(row: TaskMaterialDemandLineDto): void {
  if (!active() || !canWrite.value || row.status !== 'open') return;
  closeLine.value = row;
  mode.value = 'close';
}

function goBack(): void {
  if (mode.value === 'list') {
    emit('close');
    return;
  }
  actionReads.invalidate();
  actionPending.value = false;
  mode.value = 'list';
  actionReadError.value = '';
  closeLine.value = undefined;
  closeReason.value = '';
  closeReasonError.value = '';
  submission.reset();
  if (listStale.value) void loadList();
}

async function loadAction(): Promise<void> {
  const action = mode.value;
  if (action === 'list' || !active() || !actionReads.isActive()) return;
  const read = actionReads.begin(() => active() && mode.value === action);
  actionReadError.value = '';
  actionLoading.value = true;
  actionPending.value = true;
  try {
    if (action === 'initial') {
      const { data } = await previewTaskInitialMaterials(props.task.id, {
        signal: read.signal,
        skipErrorHandling: true,
      });
      if (
        data?.taskId !== props.task.id ||
        !Array.isArray(data.lines) ||
        !Number.isInteger(data.version) ||
        (!data.initialConfirmed &&
          (!Number.isInteger(data.productBomVersion) ||
            data.lines.some((line) => !/^[1-9][0-9]*$/.test(line.requiredQuantity))))
      ) {
        throw new ApiRequestError('初始需求未加载完整。');
      }
      if (!read.isCurrent()) return;
      if (data.productId !== taskInfo.value.productId) {
        const task = await readProductionTask(props.task.id, read.signal);
        if (!read.isCurrent()) return;
        if (task.productId !== data.productId || task.version !== data.version)
          throw new ApiRequestError('任务资料已有变化，请刷新后重试。');
        editTask.value = task;
      }
      basis.value = data;
      initialConfirmed.value = data.initialConfirmed;
    } else if (action === 'manual') {
      const task = await readProductionTask(props.task.id, read.signal);
      if (!read.isCurrent()) return;
      if (repeatFrom.value?.productId !== task.productId) repeatFrom.value = undefined;
      if (!manualReady.value && repeatFrom.value && canWriteTaskMaterials(task.status)) {
        const material = await readRepeatMaterial(repeatFrom.value, read.signal);
        if (!read.isCurrent()) return;
        repeatMaterial.value = material;
      }
      editTask.value = task;
      manualReady.value = true;
    } else {
      const id = closeLine.value?.id;
      const rows = await readOpenDemands(props.task.id, read.signal);
      if (!read.isCurrent()) return;
      closeLine.value = rows.find((row) => row.id === id);
    }
    submission.reset();
    listStale.value = true;
  } catch (cause) {
    if (read.isCurrent()) {
      const error = getRequestError(cause);
      actionReadError.value =
        error.status === 403 ? error.message : '办理依据未加载，请刷新后重试。';
    }
  } finally {
    if (read.isCurrent()) {
      actionLoading.value = false;
      actionPending.value = false;
    }
  }
}

async function refreshAction(): Promise<void> {
  if (submitting.value || actionLoading.value || refreshingDraft.value) return;
  if (mode.value === 'initial' && unconfirmed.value) {
    refreshingDraft.value = true;
    try {
      await RouteMessageBox.confirm(
        '还不能确认初始需求是否已保存。重新读取后将无法重试原请求，确定继续吗？',
        '重新读取初始需求',
        {
          type: 'warning',
          confirmButtonText: '重新读取',
          cancelButtonText: '返回核对',
        },
      );
    } catch {
      return;
    } finally {
      refreshingDraft.value = false;
    }
  }
  await loadAction();
}

async function save(): Promise<void> {
  if (!canSubmit.value || !active()) return;
  const id = props.task.id;
  if (mode.value === 'close' && closeLine.value) {
    const reason = closeReason.value.trim();
    if (!reason || [...reason].length > workOrderMaxLength.reason) {
      closeReasonError.value = reason
        ? `关闭原因最多可填写 ${workOrderMaxLength.reason} 个字符。`
        : '请填写关闭原因。';
      return;
    }
    const { id: demandId, version } = closeLine.value;
    finish(
      await submission.submit((options) =>
        closeTaskMaterialDemand(id, demandId, { version, reason }, options),
      ),
    );
    return;
  }
  const initial = basis.value;
  if (mode.value === 'initial' && initial?.productBomVersion != null) {
    const { version, productBomVersion } = initial;
    finish(
      await submission.submit((options) =>
        confirmTaskInitialMaterials(id, { version, productBomVersion }, options),
      ),
    );
  } else if (mode.value === 'manual' && editTask.value) {
    const request = editor.value?.prepare();
    if (!request) return;
    const payload = { version: editTask.value.version, ...request };
    finish(await submission.submit((options) => addTaskMaterialDemands(id, payload, options)));
  }
}

async function retry(): Promise<void> {
  if (active() && props.canUpdate && !actionLoading.value && !refreshingDraft.value)
    finish(await submission.retry());
}

function finish(result?: TaskMaterialRequestResultDto | TaskMaterialCloseResultDto): void {
  if (!result) return;
  if (mode.value === 'initial') initialConfirmed.value = true;
  if (active()) ElMessage.success(`${title.value}已完成。`);
  emit('changed');
  page.value = 1;
  listStale.value = true;
  goBack();
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      listReads.invalidate();
      actionReads.invalidate();
    } else if (mode.value === 'list' && listStale.value && !listFailed.value) {
      void loadList();
    } else if (actionPending.value) {
      void loadAction();
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.demand-heading,
.identity,
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.demand-heading {
  justify-content: space-between;
  margin-bottom: 12px;
}
.identity span,
.secondary {
  color: var(--el-text-color-secondary);
}
.actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.message {
  margin-bottom: 12px;
}
.action-body {
  min-height: 48px;
}
</style>
