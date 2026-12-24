<template>
  <el-form
    label-position="top"
    :disabled="disabled"
    @submit.prevent
  >
    <el-form-item
      label="生产任务"
      required
      :error="showErrors && !model.taskId ? '请选择生产任务。' : undefined"
    >
      <el-radio-group
        v-model="taskSearchField"
        size="small"
        aria-label="生产任务搜索范围"
        @change="tasks.search('')"
      >
        <el-radio value="taskNo">任务号</el-radio>
        <el-radio value="workOrderNo">工单号</el-radio>
        <el-radio value="productKeyword">产品</el-radio>
      </el-radio-group>
      <RemoteSearchSelect
        :key="taskSearchField"
        aria-label="生产任务"
        :model-value="model.taskId"
        :options="taskOptions"
        :loading="tasks.loading.value"
        :error="tasks.failed.value"
        :has-more="tasks.hasMore.value"
        :missing-selection-label="model.taskLabel"
        :placeholder="taskSearchPlaceholder"
        :empty-text="isReturn ? '没有符合条件且有可退领料的任务' : '没有符合条件且有可领分配的任务'"
        paginated
        @update:model-value="selectTask"
        @open="tasks.open"
        @search="tasks.search"
        @refresh="tasks.refresh"
        @load-more="tasks.loadMore"
      />
    </el-form-item>
  </el-form>
  <InventoryListPanel
    v-if="model.taskId"
    :label="isReturn ? '原领料明细' : '任务分配明细'"
    :loading="loading"
    :error="selectedOnly ? '' : error"
    :page="page"
    :page-size="pageSize"
    :total="result?.total"
    :hide-pagination="selectedOnly"
    refresh-in-query
    compact
    @refresh="refresh"
    @search="search"
    @reset="resetSearch"
    @page-change="changePage"
    @page-size-change="changePageSize"
  >
    <template
      v-if="!selectedOnly"
      #filters
    >
      <el-form-item
        v-if="isReturn"
        label="原领料单号"
      >
        <el-input
          v-model="issueOrderNo"
          class="candidate-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="可输入部分单号"
          @clear="search"
        />
      </el-form-item>
      <el-form-item label="物料">
        <el-input
          v-model="itemKeyword"
          class="candidate-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="编码或名称"
          @clear="search"
        />
      </el-form-item>
      <el-form-item
        v-if="!isReturn"
        label="库存批号"
      >
        <el-input
          v-model="batchCode"
          class="candidate-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="可输入部分批号"
          @clear="search"
        />
      </el-form-item>
    </template>
    <template
      v-if="isReturn && !selectedOnly"
      #filterActions
    >
      <el-button
        link
        type="primary"
        :aria-expanded="moreFilters"
        @click="moreFilters = !moreFilters"
      >
        {{ moreFilters ? '收起筛选' : '更多筛选'
        }}<span v-if="!moreFilters && batchCode.trim()">（1）</span>
        <el-icon class="el-icon--right"><ArrowUp v-if="moreFilters" /><ArrowDown v-else /></el-icon>
      </el-button>
    </template>
    <template
      v-if="isReturn && !selectedOnly && moreFilters"
      #extraFilters
    >
      <el-form-item label="库存批号">
        <el-input
          v-model="batchCode"
          class="candidate-filter"
          clearable
          v-bind="textLimit(inventoryMaxLength.keyword)"
          placeholder="可输入部分批号"
          @clear="search"
        />
      </el-form-item>
    </template>
    <template #actions>
      <template v-if="isReturn">
        <el-checkbox
          v-model="selectedOnly"
          :disabled="!model.lines.length"
        >
          只看已选
        </el-checkbox>
        <span class="secondary-cell">已选 {{ model.lines.length }} 条</span>
      </template>
      <template v-else>
        <span>{{ selectedOnly ? selectedLabel : '任务分配明细' }}</span>
        <el-button
          link
          type="primary"
          class="selection-switch"
          :disabled="!model.lines.length"
          @click="selectedOnly = !selectedOnly"
        >
          {{ selectedOnly ? '返回选料' : selectedLabel }}
        </el-button>
      </template>
    </template>
    <el-table
      v-loading="loading && !selectedOnly"
      :data="rows"
      row-key="id"
      max-height="min(44vh, 460px)"
      :empty-text="emptyText"
    >
      <el-table-column
        :width="isReturn ? 63 : 116"
        align="center"
      >
        <template #header>
          <el-checkbox
            v-if="!isReturn && !selectedOnly"
            :model-value="pageChecked"
            :indeterminate="pageSelectedCount > 0 && !pageChecked"
            :disabled="disabled || loading || !!error || !rows.length"
            @change="toggleLines(rows, $event === true)"
          >
            全选本页
          </el-checkbox>
          <span v-else>选择</span>
        </template>
        <template #default="{ row }">
          <el-checkbox
            :model-value="selectedLines.has(row.id)"
            :disabled="
              disabled || (!selectedLines.has(row.id) && model.lines.length >= inventoryMaxLines)
            "
            :aria-label="`选择 ${row.code} ${row.batchCode} ${isReturn ? '原领料明细 ID ' : '分配 #'}${row.id}`"
            @change="toggleLines([row], $event === true)"
          />
        </template>
      </el-table-column>
      <el-table-column
        label="物料"
        min-width="158"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ row.name }}
          <div class="secondary-cell">{{ row.code }}</div>
          <div
            v-if="!isReturn"
            class="secondary-cell"
          >
            分配 #{{ row.id }}
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="库存批次"
        prop="batchCode"
        min-width="146"
        show-overflow-tooltip
      />
      <el-table-column
        v-if="isReturn"
        label="原领料单"
        min-width="148"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ row.originalIssue?.orderNo }}
          <div class="secondary-cell">明细 ID {{ row.id }}</div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="isReturn"
        label="已领与已退"
        min-width="135"
      >
        <template #default="{ row }">
          <template v-if="row.originalIssue">
            <div>
              已领 {{ formatInventoryQuantity(row.originalIssue.issuedQuantity) }} {{ row.unit }}
            </div>
            <div class="secondary-cell">
              已退 {{ formatInventoryQuantity(row.originalIssue.returnedQuantity) }} {{ row.unit }}
            </div>
            <div
              v-if="row.originalIssue.pendingReturnQuantity !== '0'"
              class="secondary-cell"
            >
              待确认 {{ formatInventoryQuantity(row.originalIssue.pendingReturnQuantity) }}
              {{ row.unit }}
            </div>
          </template>
        </template>
      </el-table-column>
      <el-table-column
        :label="isReturn ? '剩余可退' : '整笔领料数量'"
        min-width="102"
        align="right"
      >
        <template #default="{ row }">
          {{ formatInventoryQuantity(row.availableQuantity) }} {{ row.unit }}
        </template>
      </el-table-column>
      <el-table-column
        v-if="isReturn"
        label="本次退料"
        min-width="156"
      >
        <template #default="{ row }">
          <template v-if="selectedLines.has(row.id)">
            <el-input-number
              :model-value="selectedLines.get(row.id)?.quantity"
              :min="1"
              :step="1"
              :max="inventoryMaxQuantity"
              :disabled="disabled"
              :aria-label="`本次退料数量 ${row.batchCode} 原领料明细 ID ${row.id}`"
              @update:model-value="setQuantity(row.id, $event ?? undefined)"
            />
            <div
              v-if="showErrors && errors.get(row.id)"
              class="quantity-error"
              role="alert"
            >
              {{ errors.get(row.id) }}
            </div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
    </el-table>
  </InventoryListPanel>
  <InlineHint
    v-if="showErrors && model.taskId && !model.lines.length"
    tone="danger"
  >
    {{ isReturn ? '请选择至少一条原领料明细。' : '请选择至少一条任务分配明细。' }}
  </InlineHint>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue';
import {
  inventoryMaxLength,
  inventoryMaxLines,
  inventoryMaxQuantity,
} from '@mes/contracts/inventory';
import { ElMessage } from 'element-plus';
import { computed, ref, watch } from 'vue';
import type { ListProductionReturnCandidatesParams } from '../../api/generated/api.schemas';
import {
  listProductionIssueCandidates,
  listProductionIssueTaskOptions,
  listProductionReturnCandidates,
  listProductionReturnTaskOptions,
} from '../../api/generated/inventory';
import InlineHint from '../../components/InlineHint.vue';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { textLimit } from '../../text-limit';
import { RouteMessageBox } from '../../utils/route-message-box';
import InventoryListPanel from './InventoryListPanel.vue';
import { formatInventoryQuantity } from './inventory-presentation';
import {
  productionStockQuantityError,
  type ProductionStockCandidate,
  type ProductionStockDraft,
  type ProductionStockSourceType,
} from './production-stock-draft';
import { useInventoryList } from './use-inventory-list';

const props = defineProps<{
  sourceType: ProductionStockSourceType;
  active: boolean;
  disabled: boolean;
  showErrors: boolean;
}>();
const model = defineModel<ProductionStockDraft>({ required: true });
const isReturn = computed(() => props.sourceType === 'production_return');
const taskSearchField = ref<'taskNo' | 'workOrderNo' | 'productKeyword'>('taskNo');
const taskSearchPlaceholder = computed(() => {
  if (taskSearchField.value === 'productKeyword') return '搜索产品编码或名称';
  return taskSearchField.value === 'workOrderNo' ? '搜索工单号' : '搜索任务号';
});
const itemKeyword = ref('');
const batchCode = ref('');
const issueOrderNo = ref('');
const moreFilters = ref(false);
const selectedOnly = ref(false);
const selectedLabel = computed(
  () => `已选明细（${model.value.lines.length}/${inventoryMaxLines}）`,
);
let filters: Pick<
  ListProductionReturnCandidatesParams,
  'itemKeyword' | 'batchCode' | 'issueOrderNo'
> = {};
const taskRevision = ref(0);
const tasks = usePagedSearchOptions({
  active: () => props.active,
  keywordLimit: inventoryMaxLength.keyword,
  async fetchPage({ keyword, ...page }, signal) {
    const list = isReturn.value ? listProductionReturnTaskOptions : listProductionIssueTaskOptions;
    const { data } = await list({ ...page, [taskSearchField.value]: keyword }, { signal });
    return { ...data, items: data.items.map((task) => ({ ...task, id: task.taskId })) };
  },
});
const taskOptions = computed(() =>
  tasks.items.value.map((task) => ({
    value: task.id,
    label: [task.taskNo, task.workOrderNo ?? '独立任务', task.productName, task.productCode].join(
      ' · ',
    ),
  })),
);

const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList<ProductionStockCandidate>({
    enabled: () => props.active && Boolean(model.value.taskId),
    revision: () => taskRevision.value,
    async fetchPage(page, signal) {
      const taskId = model.value.taskId!;
      const query = { ...page, taskId, ...filters };
      if (isReturn.value) {
        const { data } = await listProductionReturnCandidates(query, { signal });
        return {
          ...data,
          items: data.items.map((row) => ({
            ...row,
            id: row.originalIssueDetailId,
            originalIssue: {
              orderNo: row.originalIssueOrderNo,
              issuedQuantity: row.issuedQuantity,
              returnedQuantity: row.returnedQuantity,
              pendingReturnQuantity: row.pendingReturnQuantity,
            },
          })),
        };
      }
      const { data } = await listProductionIssueCandidates(query, { signal });
      return { ...data, items: data.items.map((row) => ({ ...row, id: row.allocationId })) };
    },
  });

const selectedLines = computed(
  () => new Map(model.value.lines.map((line) => [line.candidate.id, line])),
);
const errors = computed(
  () =>
    new Map(
      model.value.lines.map((line) => [line.candidate.id, productionStockQuantityError(line)]),
    ),
);
const selectedRows = computed(() => model.value.lines.map((line) => line.candidate));
const rows = computed(() =>
  selectedOnly.value ? selectedRows.value : error.value ? [] : (result.value?.items ?? []),
);
const pageSelectedCount = computed(
  () => rows.value.filter((row) => selectedLines.value.has(row.id)).length,
);
const pageChecked = computed(
  () => rows.value.length > 0 && pageSelectedCount.value === rows.value.length,
);
const emptyText = computed(() =>
  error.value && !selectedOnly.value
    ? '明细未加载'
    : isReturn.value
      ? '当前任务没有符合条件的可退领料明细'
      : '当前任务没有符合条件的可领分配',
);

watch(result, (value) => {
  if (!value || !model.value.lines.length) return;
  const candidates = new Map(value.items.map((candidate) => [candidate.id, candidate]));
  model.value.lines = model.value.lines.map((line) => ({
    ...line,
    candidate: candidates.get(line.candidate.id) ?? line.candidate,
  }));
});

watch(
  () => props.showErrors,
  (show) => {
    if (show && isReturn.value && model.value.lines.some(productionStockQuantityError))
      selectedOnly.value = true;
  },
);

async function selectTask(id: string | null): Promise<void> {
  if (props.disabled || id === model.value.taskId) return;
  if (model.value.lines.length) {
    const discard = await RouteMessageBox.confirm(
      '切换任务将清除已选明细和本次数量。',
      '切换生产任务',
      {
        type: 'warning',
        confirmButtonText: '切换任务',
        cancelButtonText: '保留当前任务',
      },
    ).then(
      () => true,
      () => false,
    );
    if (!discard || !props.active || props.disabled) return;
  }
  model.value = {
    ...model.value,
    taskId: id,
    taskLabel: taskOptions.value.find((task) => task.value === id)?.label ?? '',
    lines: [],
  };
  result.value = undefined;
  selectedOnly.value = false;
  moreFilters.value = false;
  clearFilters();
  page.value = 1;
  taskRevision.value += 1;
}

function toggleLines(candidates: ProductionStockCandidate[], chosen: boolean): void {
  if (props.disabled) return;
  const next = new Map(selectedLines.value);
  for (const candidate of candidates) {
    if (!chosen) next.delete(candidate.id);
    else if (!next.has(candidate.id)) next.set(candidate.id, { candidate });
  }
  if (next.size > inventoryMaxLines) {
    ElMessage.warning(
      `每张领料单最多选 ${inventoryMaxLines} 笔分配。本页未全选，请逐笔勾选或分单领料。`,
    );
    return;
  }
  model.value.lines = [...next.values()];
  if (!next.size) selectedOnly.value = false;
}

function setQuantity(id: string, quantity: number | undefined): void {
  const line = selectedLines.value.get(id);
  if (line && isReturn.value && !props.disabled) line.quantity = quantity;
}

function search(): void {
  filters = {
    itemKeyword: itemKeyword.value.trim() || undefined,
    batchCode: batchCode.value.trim() || undefined,
    ...(isReturn.value ? { issueOrderNo: issueOrderNo.value.trim() || undefined } : {}),
  };
  changePage(1);
}

function clearFilters(): void {
  itemKeyword.value = '';
  batchCode.value = '';
  issueOrderNo.value = '';
  filters = {};
}

function resetSearch(): void {
  clearFilters();
  changePage(1);
}

async function refresh(): Promise<boolean> {
  if (!model.value.taskId) return false;
  await load();
  return !error.value;
}

defineExpose({ refresh });
</script>

<style scoped>
.candidate-filter {
  max-width: 175px;
}
.selection-switch {
  margin-inline-start: auto;
}
.secondary-cell {
  color: var(--el-text-color-secondary);
}
.quantity-error {
  color: var(--el-color-danger);
  font-size: var(--el-font-size-small);
}
</style>
