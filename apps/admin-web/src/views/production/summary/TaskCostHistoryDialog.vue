<script setup lang="ts">
import { computed, onActivated, onMounted, ref, shallowRef, watch } from 'vue';
import type { TaskCostItemDto, TaskCostRecordDto } from '../../../api/generated/api.schemas';
import { getTaskCost, listTaskCosts } from '../../../api/generated/production-tasks';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { useAuthStore } from '../../../stores/auth';
import { batchPriceSourceLabels } from '../../inventory/batch-pricing-presentation';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import { amountChange, money, priceLabel } from './material-cost';

const props = defineProps<{ taskId: string; latest: TaskCostRecordDto | null }>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const active = () => auth.sessionGeneration === generation;
const { items, loading, failed, hasMore, open, refresh, loadMore } =
  usePagedSearchOptions<TaskCostItemDto>({
    active,
    async fetchPage({ page, pageSize }, signal) {
      const { data } = await listTaskCosts(
        props.taskId,
        { page, pageSize },
        { signal, skipErrorHandling: true },
      );
      return data;
    },
  });
const selectedId = ref('');
const selected = shallowRef<TaskCostRecordDto>();
const previous = computed(() =>
  items.value.find((row) => row.revision === (selected.value?.revision ?? 0) - 1),
);
const reading = ref(false);
const detailFailed = ref(false);
const reads = useLatestReadRequest(() => {
  reading.value = false;
});

async function readRecord() {
  const id = selectedId.value;
  const read = reads.begin(active);
  detailFailed.value = false;
  selected.value = undefined;
  if (id === props.latest?.id) {
    selected.value = props.latest;
    return;
  }
  reading.value = true;
  try {
    const { data } = await getTaskCost(props.taskId, id, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (read.isCurrent()) selected.value = data;
  } catch {
    if (read.isCurrent()) detailFailed.value = true;
  } finally {
    if (read.isCurrent()) reading.value = false;
  }
}

watch(items, (rows) => {
  if (!selectedId.value && rows.length) selectedId.value = rows[0].id;
});
watch(selectedId, (id) => {
  if (id === items.value.at(-1)?.id) void loadMore();
  void readRecord();
});
onMounted(open);
onActivated(() => {
  if (!items.value.length && !loading.value && !failed.value) void open();
  if (selectedId.value && !selected.value && !reading.value && !detailFailed.value)
    void readRecord();
});
</script>

<template>
  <RouteDialog
    :model-value="true"
    title="核算历史"
    width="min(1060px, calc(100% - 32px))"
    @closed="emit('close')"
  >
    <div class="detail-section-heading">
      <div class="detail-section-label">
        <strong v-if="selected"
          >{{ selected.taskNo
          }}<span v-if="selected.productName"> / {{ selected.productName }}</span></strong
        >
        <small v-if="selected">保存人 {{ selected.savedByName }}</small>
      </div>
      <div class="inline-actions">
        <label for="cost-version">核算记录</label>
        <el-select
          id="cost-version"
          v-model="selectedId"
          :loading="loading && !items.length"
          placeholder="选择核算记录"
        >
          <el-option
            v-for="entry in items"
            :key="entry.id"
            :value="entry.id"
            :label="'第 ' + entry.revision + ' 次 · ' + formatOrderTime(entry.savedAt)"
          />
          <template
            v-if="hasMore || failed"
            #footer
          >
            <el-button
              type="primary"
              link
              :loading="loading"
              @click="failed ? refresh() : loadMore()"
            >
              {{ failed ? '重试' : '加载更早记录' }}
            </el-button>
          </template>
        </el-select>
      </div>
    </div>
    <el-alert
      v-if="failed || detailFailed"
      type="error"
      :closable="false"
    >
      {{ detailFailed ? '核算明细未加载。' : '核算记录未加载。' }}
      <el-button
        link
        type="primary"
        @click="detailFailed ? readRecord() : refresh()"
        >重试</el-button
      >
    </el-alert>
    <el-skeleton
      v-if="reading || (!items.length && loading)"
      :rows="4"
      animated
    />
    <template v-else-if="selected">
      <div class="history-values">
        <span
          >材料费合计 <strong>{{ money(selected.totalAmount) }}</strong> 元</span
        >
        <span>订单数量 {{ formatQuantity(selected.plannedQuantity, selected.unit) }}</span>
        <span>已确认产出 {{ formatQuantity(selected.outputQuantity, selected.unit) }}</span>
        <span
          >单件材料费 {{ money(selected.unitCost, 4) }} 元{{
            selected.unit ? '/' + selected.unit : ''
          }}</span
        >
        <span v-if="previous"
          >材料费较上次{{ amountChange(selected.totalAmount, previous.totalAmount) }}</span
        >
      </div>
      <el-table
        :data="selected.lines"
        row-key="issueId"
        empty-text="保存时没有已确认的领料"
        max-height="50vh"
      >
        <el-table-column
          label="物料"
          min-width="125"
        >
          <template #default="{ row }">
            {{ row.materialName }}
            <div class="secondary">{{ row.materialCode }}</div>
          </template>
        </el-table-column>
        <el-table-column
          label="库存批次 / 领料单号"
          min-width="162"
        >
          <template #default="{ row }">
            {{ row.batchCode }}
            <div class="secondary">{{ row.orderNo }} · 明细 ID {{ row.issueId }}</div>
          </template>
        </el-table-column>
        <el-table-column
          label="已领"
          min-width="65"
          align="right"
        >
          <template #default="{ row }">{{ formatQuantity(row.issuedQuantity) }}</template>
        </el-table-column>
        <el-table-column
          label="已退"
          min-width="65"
          align="right"
        >
          <template #default="{ row }">{{ formatQuantity(row.returnedQuantity) }}</template>
        </el-table-column>
        <el-table-column
          label="净领"
          min-width="94"
          align="right"
        >
          <template #default="{ row }">{{
            formatQuantity(row.issuedQuantity - row.returnedQuantity, row.unit)
          }}</template>
        </el-table-column>
        <el-table-column
          label="单价来源"
          min-width="100"
          align="center"
        >
          <template #default="{ row }: { row: TaskCostRecordDto['lines'][number] }">
            {{ row.source ? batchPriceSourceLabels[row.source] : '—' }}
          </template>
        </el-table-column>
        <el-table-column
          label="采用单价"
          min-width="134"
          align="right"
        >
          <template #default="{ row }">{{
            row.unitPrice === null ? '—' : priceLabel(row.unitPrice, row.source, row.unit)
          }}</template>
        </el-table-column>
        <el-table-column
          label="金额（元）"
          min-width="108"
          align="right"
        >
          <template #default="{ row }">{{ money(row.amount) }}</template>
        </el-table-column>
      </el-table>
    </template>
    <el-empty
      v-else-if="!failed && !detailFailed"
      description="暂无核算记录"
    />
    <template #footer><el-button @click="emit('close')">关闭</el-button></template>
  </RouteDialog>
</template>

<style scoped>
.detail-section-heading {
  margin-bottom: 14px;
}
.inline-actions .el-select {
  width: 260px;
  max-width: 100%;
}
.history-values {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  padding: 12px;
  background: var(--el-fill-color-light);
  margin-bottom: 12px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
