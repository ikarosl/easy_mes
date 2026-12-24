<template>
  <RouteDialog
    :model-value="active"
    title="待入库产出"
    width="min(1020px, calc(100% - 24px))"
    :before-close="close"
    :show-close="!submitting"
    :close-on-press-escape="!submitting"
  >
    <div :inert="locked">
      <InventoryListPanel
        label="待入库产出"
        :loading="loading"
        :error="error"
        :page="page"
        :page-size="pageSize"
        :total="result?.total"
        total-suffix="笔"
        compact
        refresh-in-query
        @search="search"
        @reset="reset"
        @refresh="refresh"
        @page-change="changePage"
        @page-size-change="changePageSize"
      >
        <template #filters>
          <el-form-item label="产出编号">
            <el-input
              v-model="outputNo"
              class="number-filter"
              clearable
              v-bind="textLimit(inventoryMaxLength.keyword)"
              :placeholder="'如 ' + productionOutputNo('123')"
              @clear="search"
            />
          </el-form-item>
          <el-form-item label="任务号">
            <el-input
              v-model="taskNo"
              class="number-filter"
              clearable
              v-bind="textLimit(inventoryMaxLength.keyword)"
              placeholder="可输入部分任务号"
              @clear="search"
            />
          </el-form-item>
        </template>
        <template #filterActions>
          <el-button
            link
            type="primary"
            :aria-expanded="moreFilters"
            @click="moreFilters = !moreFilters"
          >
            {{ moreFilters ? '收起筛选' : '更多筛选'
            }}<span v-if="!moreFilters && extraFilterCount">（{{ extraFilterCount }}）</span>
            <el-icon class="el-icon--right"
              ><ArrowUp v-if="moreFilters" /><ArrowDown v-else
            /></el-icon>
          </el-button>
        </template>
        <template
          v-if="moreFilters"
          #extraFilters
        >
          <el-form-item label="追踪卡号">
            <el-input
              v-model="cardNo"
              clearable
              v-bind="textLimit(inventoryMaxLength.keyword)"
              placeholder="可输入部分卡号"
              @clear="search"
            />
          </el-form-item>
          <el-form-item label="产品">
            <el-input
              v-model="productKeyword"
              clearable
              v-bind="textLimit(inventoryMaxLength.keyword)"
              placeholder="编码或名称"
              @clear="search"
            />
          </el-form-item>
        </template>
        <el-table
          v-loading="loading"
          :data="rows"
          row-key="outputId"
          :empty-text="error ? '待入库产出未加载' : '没有符合条件的待入库产出'"
          max-height="min(44vh, 460px)"
        >
          <el-table-column
            v-if="canConfirm"
            width="48"
            align="center"
            fixed="left"
          >
            <template #header>
              <el-checkbox
                aria-label="全选本页可合并入库的产出"
                :title="pageGroup.length ? '全选本页可合并入库的产出' : '请先勾选一笔产出'"
                :model-value="pageChecked"
                :indeterminate="pagePartial"
                :disabled="disabled || !pageGroup.length || (full && !pageChecked)"
                @change="toggle(pageGroup, !!$event)"
              />
            </template>
            <template #default="{ row }">
              <el-checkbox
                :aria-label="
                  '选择产出 ' + productionOutputNo(row.outputId) + ' ' + (row.cardNo || '手动登记')
                "
                :model-value="selected.has(row.outputId)"
                :disabled="disabled || !canSelect(row)"
                @change="toggle([row], !!$event)"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="产出编号 / 来源"
            min-width="175"
          >
            <template #default="{ row }">
              <strong>{{ productionOutputNo(row.outputId) }}</strong>
              <div class="output-code">{{ row.cardNo || '手动登记' }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="任务号"
            prop="taskNo"
            min-width="145"
            show-overflow-tooltip
          />
          <el-table-column
            label="产品"
            min-width="150"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <div>{{ row.productName }}</div>
              <div class="output-code">{{ row.productCode }}</div>
            </template>
          </el-table-column>
          <el-table-column
            label="产出量"
            min-width="112"
            align="right"
          >
            <template #default="{ row }"
              >{{ formatInventoryQuantity(row.quantity) }} {{ row.unit }}</template
            >
          </el-table-column>
          <el-table-column
            label="备注"
            prop="remark"
            min-width="110"
            show-overflow-tooltip
          />
          <el-table-column
            label="登记时间"
            min-width="160"
          >
            <template #default="{ row }">{{ formatInventoryTime(row.confirmedAt) }}</template>
          </el-table-column>
        </el-table>
      </InventoryListPanel>
    </div>
    <template #footer>
      <div
        v-if="canConfirm"
        class="receipt-footer"
      >
        <template v-if="first">
          <div class="group-heading">
            <div class="group-name">
              <strong>{{ first.taskNo }}</strong>
              <span>{{ first.productCode }} / {{ first.productName }}</span>
            </div>
            <el-button
              link
              type="primary"
              :disabled="locked"
              @click="needsRefresh ? refresh() : clearSelection()"
              >清空选择</el-button
            >
          </div>
          <div
            class="selected-cards"
            aria-label="已选产出"
          >
            <el-tag
              v-for="row in chosen"
              :key="row.outputId"
              :closable="!locked && !needsRefresh"
              @close="toggle([row], false)"
            >
              {{ row.cardNo || productionOutputNo(row.outputId) }} ·
              {{ formatInventoryQuantity(row.quantity) }} {{ row.unit }}
            </el-tag>
          </div>
        </template>
        <SubmissionNotice
          :message="failure || staleMessage"
          :unconfirmed="unconfirmed"
          :retryable="retryable"
          :busy="submitting"
          :conflict="needsRefresh"
          allow-discard
          can-refresh
          @retry="confirm(true)"
          @discard="close"
          @refresh="refresh"
        />
        <div class="receipt-actions">
          <div
            class="receipt-summary"
            aria-live="polite"
          >
            <strong v-if="first">
              已选 {{ chosen.length }} 笔，入库量 {{ formatInventoryQuantity(total) }}
              {{ first.unit }}，合为 1 批
            </strong>
            <span v-else
              >同一任务的同种产品可合并入库，单位须一致。每笔须全部实收，一次最多选
              {{ outputInboundLimit }} 笔。</span
            >
            <div
              v-if="first"
              class="receipt-note"
            >
              {{
                full ? '已选满 ' + outputInboundLimit + ' 笔。' : ''
              }}请核对每笔实收数量。确认后生成 1 张入库单，不能撤销或更改入库量。
            </div>
          </div>
          <div class="buttons">
            <el-button
              :disabled="submitting"
              @click="close"
              >关闭</el-button
            >
            <el-button
              type="primary"
              :disabled="disabled || !first"
              :loading="submitting"
              @click="confirm(false)"
              >确认入库</el-button
            >
          </div>
        </div>
      </div>
      <el-button
        v-else
        @click="close"
        >关闭</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue';
import { productionOutputNo } from '@mes/contracts/production';
import {
  inventoryMaxLength,
  outputInboundLimit,
  outputInboundPermissions,
} from '@mes/contracts/inventory';
import { ElMessage } from 'element-plus';
import { computed, ref, watch } from 'vue';
import type {
  InventoryCommandResultDto,
  ListOutputInboundCandidatesParams,
  OutputInboundCandidateDto,
} from '../../api/generated/api.schemas';
import { confirmOutputInbound, listOutputInboundCandidates } from '../../api/generated/inventory';
import RouteDialog from '../../components/RouteDialog.vue';
import SubmissionNotice from '../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useAuthStore } from '../../stores/auth';
import { textLimit } from '../../text-limit';
import { lastOutputChange, publishOutputChange } from '../production/output/output-changes';
import InventoryListPanel from './InventoryListPanel.vue';
import { formatInventoryQuantity, formatInventoryTime } from './inventory-presentation';
import { useInventoryList } from './use-inventory-list';
import { useOutputInboundSelection } from './use-output-inbound-selection';

const props = defineProps<{ active: boolean }>();
const emit = defineEmits<{ close: []; confirmed: [orderId: string] }>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const canConfirm = computed(() => auth.hasPermission(outputInboundPermissions.confirm));
const revision = ref(0);
const outputNo = ref('');
const taskNo = ref('');
const cardNo = ref('');
const productKeyword = ref('');
const moreFilters = ref(false);
const extraFilterCount = computed(
  () => [cardNo.value, productKeyword.value].filter((value) => value.trim()).length,
);
const staleMessage = ref('');
let filters: ListOutputInboundCandidatesParams = {};

const submission = useIdempotentSubmission<InventoryCommandResultDto>(
  {
    isCurrent: () => auth.sessionGeneration === generation && canConfirm.value,
    isActive: () => props.active,
  },
  (result) => !!result.id,
  'transport',
  (error) =>
    error.status === 409 &&
    (error.code === 'CONCURRENT_MODIFICATION' || !!error.code?.startsWith('PRODUCTION_OUTPUT_')),
);
const { submitting, unconfirmed, failure, retryable, rejectionCode, conflict } = submission;
const locked = computed(() => submitting.value || unconfirmed.value);
const needsRefresh = computed(
  () => !!staleMessage.value || conflict.value || !!rejectionCode.value,
);
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList<OutputInboundCandidateDto>({
    enabled: () => props.active && !locked.value,
    revision: () => revision.value,
    async fetchPage(paging, signal) {
      const { data } = await listOutputInboundCandidates({ ...paging, ...filters }, { signal });
      return data;
    },
  });
const rows = computed(() => (error.value ? [] : (result.value?.items ?? [])));
const {
  selected,
  chosen,
  first,
  total,
  full,
  canSelect,
  pageGroup,
  pageChecked,
  pagePartial,
  toggle,
  clear,
} = useOutputInboundSelection(() => rows.value);
const disabled = computed(
  () => loading.value || locked.value || needsRefresh.value || !!error.value,
);
const closeStatus = computed(() =>
  submitting.value ? 'saving' : unconfirmed.value || first.value ? 'dirty' : 'clean',
);
defineExpose({ closeStatus });

watch(lastOutputChange, (change) => {
  if (first.value && !locked.value && (!change?.taskId || first.value.taskId === change.taskId)) {
    staleMessage.value = '所选任务的产出有变化，请刷新后重新勾选。';
  }
  revision.value += 1;
});

function clearSelection(): void {
  if (locked.value) return;
  clear();
  staleMessage.value = '';
  submission.reset();
}
function search(): void {
  if (locked.value) return;
  if (first.value) ElMessage.info('已清空上次查询选中的产出。');
  clearSelection();
  filters = {
    outputNo: outputNo.value.trim() || undefined,
    taskNo: taskNo.value.trim() || undefined,
    cardNo: cardNo.value.trim() || undefined,
    productKeyword: productKeyword.value.trim() || undefined,
  };
  changePage(1);
}
function reset(): void {
  if (locked.value) return;
  outputNo.value = '';
  taskNo.value = '';
  cardNo.value = '';
  productKeyword.value = '';
  search();
}
function refresh(): void {
  if (locked.value) return;
  if (first.value) ElMessage.info('已清空原来的选择，请重新勾选。');
  clearSelection();
  void load();
}

async function confirm(retry: boolean): Promise<void> {
  const group = first.value;
  if (!group || !canConfirm.value || !props.active || (!retry && disabled.value)) return;
  const outputs = chosen.value.map(({ outputId, version }) => ({ outputId, version }));
  const result = retry
    ? await submission.retry()
    : await submission.submit((request) => confirmOutputInbound({ outputs }, request));
  if (!result) return;
  clear();
  publishOutputChange(group.taskId);
  if (props.active)
    ElMessage.success('已将 ' + outputs.length + ' 笔产出合为 1 批入库，成品库存已更新。');
  emit('confirmed', result.id);
}

async function close(): Promise<void> {
  if (!first.value || (await submission.confirmDiscard(true))) emit('close');
}
</script>

<style scoped>
.number-filter {
  max-width: 188px;
}
.output-code {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.receipt-footer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  text-align: left;
}
.group-heading,
.group-name,
.selected-cards,
.receipt-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
}
.group-heading,
.receipt-actions {
  justify-content: space-between;
}
.group-name,
.receipt-summary {
  flex: 1 1 320px;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.group-name strong {
  color: var(--el-text-color-primary);
}
.selected-cards {
  max-height: 84px;
  overflow-y: auto;
  gap: 6px;
}
.selected-cards .el-tag {
  height: auto;
  min-height: 24px;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.receipt-summary strong {
  font-size: 16px;
  color: var(--el-text-color-primary);
  font-variant-numeric: tabular-nums;
}
.receipt-note {
  color: var(--el-color-warning-dark-2);
  font-size: 13px;
}
.buttons {
  margin-left: auto;
  white-space: nowrap;
}
</style>
