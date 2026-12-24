<template>
  <TaskMutationDialog
    :visible="visible"
    :title="title"
    :confirm-label="mode === 'list' ? undefined : title"
    width="min(1040px, calc(100% - 32px))"
    body-class="task-material-demand-dialog-body"
    :submitting="submitting"
    :failure="submissionFailure"
    :retryable="submission.retryable.value"
    :dirty="dirty"
    :danger="mode === 'close'"
    :show-back="mode !== 'list'"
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
          :loading="listLoading"
          @click="loadList()"
          >刷新用料需求</el-button
        >
        <el-button
          v-if="canViewPurchases && task.releasedAt"
          @click="$emit('purchases', task)"
          >本任务采购单</el-button
        >
        <el-button
          v-if="canWrite && initialConfirmed === false"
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
      <MasterDetailWorkspace
        class="demand-workspace"
        master-label="需求分组"
        detail-label="需求明细"
      >
        <template #master>
          <div class="demand-groups">
            <div class="group-heading">需求分组</div>
            <div class="group-list">
              <button
                v-for="group in demandGroups"
                :key="group.requestId"
                type="button"
                class="demand-group-item"
                :class="{ active: selectedGroupKey === group.requestId }"
                :disabled="listLoading"
                @click="selectGroup(group.requestId)"
              >
                <span class="group-item-name">
                  {{ materialRequestKindLabels[group.requestKind as MaterialRequestKind] }} #{{
                    group.requestId
                  }}
                </span>
                <span class="group-item-count"
                  >{{ group.lineCount }} 条<span v-if="group.openLineCount">
                    · {{ group.openLineCount }} 条待领</span
                  ></span
                >
                <span class="group-item-date">{{ formatOrderTime(group.createdAt) }}</span>
                <el-tooltip
                  v-if="group.reason"
                  class="group-item-reason-wrapper"
                  :content="group.reason"
                  placement="right-start"
                  :show-after="250"
                >
                  <span class="group-item-reason">{{ group.reason }}</span>
                </el-tooltip>
              </button>
            </div>
            <div
              v-if="!demandGroups.length && !listLoading"
              class="group-empty"
            >
              暂无需求分组
            </div>
            <PaginationFooter
              class="workspace-pagination group-pagination"
              :total="groupTotal"
              :current-page="groupPage"
              :page-size="groupPageSize"
              :disabled="listLoading"
              :show-page-size="false"
              total-suffix="个分组"
              layout="prev, pager, next"
              compact
              @page-change="changeGroupPage"
            />
          </div>
        </template>

        <template #detail>
          <div class="demand-details">
            <div class="demand-list-heading">
              <div>
                <strong>{{ activeGroupTitle }}</strong>
                <span class="secondary">{{ detailTotal }} 条需求</span>
              </div>
              <el-select
                v-model="statusFilter"
                class="status-filter"
                size="small"
                aria-label="需求状态"
                @change="changeStatusFilter"
              >
                <el-option
                  label="全部状态"
                  value="all"
                />
                <el-option
                  v-for="status in demandStatuses"
                  :key="status"
                  :label="materialDemandStatusLabels[status]"
                  :value="status"
                />
              </el-select>
            </div>

            <el-table
              v-loading="listLoading"
              :data="demandRows"
              :empty-text="listFailed ? '用料需求未加载' : '暂无用料需求'"
              row-key="id"
              max-height="53vh"
              :scrollbar-tabindex="0"
            >
              <el-table-column
                label="物料"
                min-width="112"
                align="center"
              >
                <template #default="{ row }">
                  <div class="material-cell">
                    <div class="material-code">{{ row.materialCode }}</div>
                    <div class="secondary">{{ row.materialName }} · {{ row.unit }}</div>
                  </div>
                </template>
              </el-table-column>
              <el-table-column
                v-for="column in quantityColumns"
                :key="column.field"
                :label="column.label"
                min-width="70"
                align="center"
              >
                <template #default="{ row }">
                  {{ formatQuantity(row[column.field], row.unit) }}
                </template>
              </el-table-column>
              <el-table-column
                label="状态"
                min-width="70"
                align="center"
              >
                <template #default="{ row }">
                  <el-tag
                    size="small"
                    :type="statusTagTypes[row.status as MaterialDemandStatus]"
                  >
                    {{ materialDemandStatusLabels[row.status as MaterialDemandStatus] }}
                  </el-tag>
                  <div
                    v-if="row.retainedForWorkOrderId"
                    class="secondary status-note"
                  >
                    保留给原工单备料
                  </div>
                </template>
              </el-table-column>
              <el-table-column
                v-if="canWrite"
                label="操作"
                width="112"
                fixed="right"
                align="center"
              >
                <template #default="{ row }">
                  <div class="row-actions">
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
                  </div>
                </template>
              </el-table-column>
            </el-table>
            <PaginationFooter
              class="workspace-pagination detail-pagination"
              :total="detailTotal"
              :current-page="detailPage"
              :page-size="detailPageSize"
              :disabled="listLoading"
              total-suffix="条需求"
              compact
              @update:page-size="changePageSize"
              @page-change="changePage"
            />
          </div>
        </template>
      </MasterDetailWorkspace>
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
        任务产品已从 {{ task.productCode }} 更正为 {{ taskInfo.productCode }}，请核对本次需求。
      </InlineHint>
      <TaskInitialMaterialEditor
        v-if="mode === 'initial' && basis?.lines.length && !basis.initialConfirmed"
        :key="basis.productId"
        ref="initialEditor"
        :basis="basis"
        :unit="taskInfo.unit"
        :disabled="actionLocked"
      />
      <template v-else-if="mode === 'manual' && basis">
        <InlineHint
          v-if="repeatFrom && !repeatMaterial"
          tone="warning"
          class="message"
          >物料 {{ repeatFrom.materialCode }} 当前不可选，请改选其他物料。</InlineHint
        >
        <TaskMaterialRequestEditor
          key="manual"
          ref="editor"
          :basis="basis"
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
              v-bind="textLimit(workOrderMaxLength.reason)"
              show-word-limit
              @input="closeReasonError = ''"
            />
          </el-form-item>
        </el-form>
      </template>
    </div>
    <template #recovery>
      <el-button
        v-if="
          actionReadError ||
          (submission.failure.value && !(mode === 'manual' && unconfirmed)) ||
          (mode === 'initial' && blockedReason)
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
import { textLimit } from '../../../text-limit';
import { materialRequestKindLabels, workOrderMaxLength } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type {
  MaterialDemandStatus,
  MaterialRequestKind,
  TaskMaterialCloseResultDto,
  TaskMaterialDemandGroupDto,
  TaskMaterialDemandLineDto,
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
import MasterDetailWorkspace from '../../../components/MasterDetailWorkspace.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useIdempotentSubmission } from '../../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { RouteMessageBox } from '../../../utils/route-message-box';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TaskInitialMaterialEditor from './TaskInitialMaterialEditor.vue';
import TaskMaterialRequestEditor from './TaskMaterialRequestEditor.vue';
import TaskMutationDialog from './TaskMutationDialog.vue';
import {
  canWriteTaskMaterials,
  materialDemandStatusLabels,
  readTaskMaterialDemandGroupDemands,
  readTaskMaterialDemandGroups,
  readOpenDemands,
  readRepeatMaterial,
} from './task-material-demand';
import { readProductionTask, type ProductionTask, type ProductionTaskItem } from './task-requests';

const props = defineProps<{
  task: ProductionTaskItem;
  visible: boolean;
  canUpdate: boolean;
  canViewPurchases: boolean;
  scope: WorkOrderPageScope;
}>();
const emit = defineEmits<{
  close: [];
  changed: [];
  purchases: [task: ProductionTaskItem];
}>();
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
const groupPage = ref(1);
const groupPageSize = ref(10);
const groupTotal = ref(0);
const demandGroups = shallowRef<TaskMaterialDemandGroupDto[]>([]);
const selectedGroupKey = ref('');
const detailPage = ref(1);
const detailPageSize = ref(10);
const detailTotal = ref(0);
const demandRows = shallowRef<TaskMaterialDemandLineDto[]>([]);
const listLoading = ref(false);
const listFailed = ref(false);
const listReads = useLatestReadRequest(() => (listLoading.value = false));
const listStale = ref(true);
const initialConfirmed = ref<boolean>();
const statusFilter = ref<'all' | MaterialDemandStatus>('all');
const quantityColumns = [
  { label: '需求', field: 'requestedQuantity' },
  { label: '待领', field: 'outstandingQuantity' },
  { label: '已关闭', field: 'closedQuantity' },
] as const;
const demandStatuses: MaterialDemandStatus[] = ['open', 'fulfilled', 'closed'];
const statusTagTypes = {
  open: 'warning',
  fulfilled: 'success',
  closed: 'info',
} as const;
const activeGroup = computed(() =>
  demandGroups.value.find((group) => group.requestId === selectedGroupKey.value),
);
const activeGroupTitle = computed(() => {
  if (!activeGroup.value) return '暂无需求分组';
  return `${materialRequestKindLabels[activeGroup.value.requestKind as MaterialRequestKind]} #${activeGroup.value.requestId}`;
});
const basis = shallowRef<TaskMaterialPreviewDto>();
const editTask = shallowRef<ProductionTask>();
const taskInfo = computed(() => editTask.value ?? props.task);
const repeatFrom = shallowRef<TaskMaterialDemandLineDto>();
const repeatMaterial = shallowRef<TaskMaterialOptionDto>();
const closeLine = shallowRef<TaskMaterialDemandLineDto>();
const closeReason = ref('');
const closeReasonError = ref('');
const editor = useTemplateRef<InstanceType<typeof TaskMaterialRequestEditor>>('editor');
const initialEditor =
  useTemplateRef<InstanceType<typeof TaskInitialMaterialEditor>>('initialEditor');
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
const hasDraft = computed(
  () => !!initialEditor.value?.dirty || !!editor.value?.dirty || !!closeReason.value.trim(),
);
const dirty = computed(() => mode.value !== 'list' && (hasDraft.value || unconfirmed.value));
defineExpose({ dirty, submitting });

const canWrite = computed(
  () =>
    props.canUpdate &&
    canWriteTaskMaterials(
      mode.value === 'initial' || mode.value === 'manual'
        ? (basis.value?.status ?? taskInfo.value.status)
        : taskInfo.value.status,
    ),
);
const blockedReason = computed(() => {
  if (!canWrite.value) return '已下达或正在执行的任务可以办理用料需求。';
  if (mode.value === 'initial') {
    if (basis.value?.initialConfirmed) return '任务已确认初始需求，缺料时可人工追加。';
    if (basis.value && !basis.value.lines.length) return '当前产品没有可带出的物料清单。';
    if (basis.value?.lines.some((line) => !line.selectable))
      return '物料或直属分类已停用，请核对产品物料清单。';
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
  if (mode.value === 'initial')
    return basis.value?.productBomVersion != null && !!initialEditor.value?.lines;
  if (mode.value === 'manual') return Boolean(editor.value?.hasEntries && basis.value);
  return mode.value === 'close' && Boolean(closeLine.value);
});

async function loadList(scope: 'groups' | 'details' = 'groups'): Promise<void> {
  if (!active() || !listReads.isActive()) return;
  const read = listReads.begin(active);
  listLoading.value = true;
  listFailed.value = false;
  listStale.value = true;
  try {
    if (scope === 'groups') {
      const result = await readTaskMaterialDemandGroups(
        props.task.id,
        groupPage.value,
        groupPageSize.value,
        read.signal,
      );
      if (!read.isCurrent()) return;
      demandGroups.value = result.items;
      groupTotal.value = result.total;
      initialConfirmed.value = result.initialConfirmed;
      selectedGroupKey.value = activeGroup.value?.requestId ?? result.items[0]?.requestId ?? '';
      detailPage.value = 1;
    }
    const requestId = selectedGroupKey.value;
    if (!requestId || demandRows.value[0]?.requestId !== requestId) {
      demandRows.value = [];
      detailTotal.value = 0;
    }
    if (requestId) {
      const details = await readTaskMaterialDemandGroupDemands(
        props.task.id,
        requestId,
        detailPage.value,
        detailPageSize.value,
        statusFilter.value,
        read.signal,
      );
      if (!read.isCurrent()) return;
      demandRows.value = details.items;
      detailTotal.value = details.total;
    }
    listStale.value = false;
  } catch {
    if (read.isCurrent()) {
      demandRows.value = [];
      detailTotal.value = 0;
      listFailed.value = true;
    }
  } finally {
    if (read.isCurrent()) listLoading.value = false;
  }
}

function selectGroup(requestId: string): void {
  if (requestId === selectedGroupKey.value) return;
  selectedGroupKey.value = requestId;
  detailPage.value = 1;
  void loadList('details');
}

function changeGroupPage(next: number): void {
  if (groupPage.value === next) return;
  groupPage.value = next;
  void loadList();
}

function changePage(next: number): void {
  if (detailPage.value === next) return;
  detailPage.value = next;
  void loadList('details');
}

function changePageSize(size: number): void {
  if (detailPageSize.value === size) return;
  detailPageSize.value = size;
  detailPage.value = 1;
  void loadList('details');
}

function changeStatusFilter(): void {
  detailPage.value = 1;
  void loadList('details');
}

function openAction(next: 'initial' | 'manual', previousDemand?: TaskMaterialDemandLineDto): void {
  if (!active() || !canWrite.value) return;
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
    if (action === 'initial' || action === 'manual') {
      const { data } = await previewTaskInitialMaterials(props.task.id, {
        signal: read.signal,
        skipErrorHandling: true,
      });
      if (
        data?.taskId !== props.task.id ||
        !Array.isArray(data.lines) ||
        !Number.isInteger(data.version) ||
        !Number.isInteger(data.productBomVersion) ||
        !Number.isInteger(data.plannedQuantity) ||
        data.lines.some(
          (line) =>
            !line.materialId ||
            typeof line.selectable !== 'boolean' ||
            !Number.isInteger(line.quantityPerUnit) ||
            line.quantityPerUnit < 1 ||
            !/^[1-9][0-9]*$/.test(line.requiredQuantity),
        )
      ) {
        throw new ApiRequestError('任务物料清单未加载完整。');
      }
      if (!read.isCurrent()) return;
      if (data.productId !== taskInfo.value.productId) {
        const task = await readProductionTask(props.task.id, read.signal);
        if (!read.isCurrent()) return;
        if (task.productId !== data.productId || task.version !== data.version)
          throw new ApiRequestError('任务资料已有变化，请刷新后重试。');
        editTask.value = task;
      }
      if (repeatFrom.value?.productId !== data.productId) repeatFrom.value = undefined;
      if (!basis.value && repeatFrom.value && canWriteTaskMaterials(data.status)) {
        const previous = repeatFrom.value;
        const line = data.lines.find((item) => item.materialId === previous.materialId);
        const material = line ?? (await readRepeatMaterial(previous, read.signal));
        if (!read.isCurrent()) return;
        repeatMaterial.value = line?.selectable === false ? undefined : material;
      }
      basis.value = data;
      initialConfirmed.value = data.initialConfirmed;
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
  const preview = basis.value;
  if (!preview) return;
  if (mode.value === 'initial') {
    const lines = initialEditor.value?.lines;
    if (!lines) return;
    const { version, productBomVersion } = preview;
    finish(
      await submission.submit((options) =>
        confirmTaskInitialMaterials(id, { version, productBomVersion, lines }, options),
      ),
    );
  } else if (mode.value === 'manual') {
    const request = editor.value?.prepare();
    if (!request) return;
    const payload = { version: preview.version, ...request };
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
  groupPage.value = 1;
  detailPage.value = 1;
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
.demand-workspace {
  flex: 1;
  min-height: 0;
}
.workspace-pagination.pagination-footer--compact {
  flex-direction: row;
  align-items: center;
  justify-content: flex-end;
  min-height: 48px;
  padding: 8px 0 0;
}
.workspace-pagination.pagination-footer--compact :deep(.table-footer-right) {
  justify-content: flex-end;
}
.group-pagination,
.detail-pagination {
  flex: 0 0 auto;
}
.demand-groups {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.group-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.group-heading {
  padding: 4px 8px 10px;
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}
.demand-group-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  width: 100%;
  padding: 10px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--el-text-color-regular);
  cursor: pointer;
  text-align: left;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}
.demand-group-item:hover {
  background: var(--el-fill-color);
}
.demand-group-item.active {
  border-color: var(--el-color-primary-light-7);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.group-item-name {
  overflow: hidden;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.group-item-count,
.group-item-date,
.group-empty {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.group-item-count {
  margin-left: 8px;
  white-space: nowrap;
}
.group-item-date {
  grid-column: 1 / -1;
  margin-top: 4px;
}
.group-item-reason {
  margin-top: 4px;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.group-item-reason-wrapper {
  display: block;
  grid-column: 1 / -1;
  min-width: 0;
}
.material-cell {
  text-align: center;
}
.material-code {
  color: var(--el-text-color-primary);
  font-weight: 400;
}
.demand-details {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.demand-details :deep(.el-table .cell) {
  padding-inline: 6px;
  word-break: normal;
  overflow-wrap: anywhere;
}
.demand-list-heading {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}
.demand-list-heading > div:first-child {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.status-filter {
  width: 120px;
}
.identity span,
.secondary {
  color: var(--el-text-color-secondary);
}
.actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.status-note {
  margin-top: 4px;
  font-size: 12px;
}
.row-actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
}
.row-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.message {
  margin-bottom: 12px;
}
.action-body {
  flex: 1;
  overflow: auto;
  min-height: 48px;
}
:global(.task-material-demand-dialog-body) {
  display: flex;
  flex-direction: column;
  height: min(680px, calc(90vh - 150px));
  min-height: min(680px, calc(90vh - 150px));
  overflow: hidden !important;
}
@media (max-width: 900px) {
  .demand-workspace {
    grid-template-columns: 1fr;
  }
  .demand-groups {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding: 8px;
  }
  .group-heading {
    align-self: center;
    flex: 0 0 auto;
    padding: 4px 8px;
  }
  .demand-group-item {
    flex: 0 0 170px;
  }
  .group-empty {
    align-self: center;
    white-space: nowrap;
  }
}
</style>
