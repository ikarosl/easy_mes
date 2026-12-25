<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { batchPriceSources, type BatchPriceSource } from '@mes/contracts/inventory';
import { batchPriceSourceLabels } from '../../inventory/batch-pricing-presentation';
import RouteDialog from '../../../components/RouteDialog.vue';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import type { TaskMaterialIssueDto } from '../../../api/generated/api.schemas';
import { costShare, money, priceLabel, sumAmount, unitCost, type CostGroup } from './material-cost';

const props = defineProps<{
  materials: CostGroup[];
  total: string | null;
  output: number;
  outputUnit: string | null;
  canEdit: boolean;
}>();
const emit = defineEmits<{
  selectSource: [issue: TaskMaterialIssueDto, source: BatchPriceSource];
}>();
const quantityColumns = [
  { key: 'issued', label: '已领' },
  { key: 'returned', label: '已退' },
  { key: 'net', label: '净领' },
  { key: 'pending', label: '待领' },
  { key: 'closed', label: '已关闭' },
] as const;
const filter = ref<'all' | 'added' | 'returned' | 'pending' | 'missing'>('all');
const materialCode = ref('');
const materialName = ref('');
const batchCode = ref('');
const hasSearch = computed(() =>
  Boolean(materialCode.value || materialName.value || batchCode.value),
);

function resetFilters() {
  filter.value = 'all';
  materialCode.value = '';
  materialName.value = '';
  batchCode.value = '';
}

function containsText(value: string, term: string) {
  return value.toLowerCase().includes(term.toLowerCase());
}
const filtered = computed(() =>
  props.materials.filter(
    (row) =>
      (filter.value === 'all' || row[filter.value] > 0) &&
      containsText(row.code, materialCode.value) &&
      containsText(row.name, materialName.value) &&
      (!batchCode.value ||
        row.lines.some((issue) => containsText(issue.batchCode, batchCode.value))),
  ),
);
const share = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 });
function summary({ columns }: { columns: { property?: string }[] }) {
  const amount = sumAmount(filtered.value);
  const ratio = costShare(amount, props.total);
  return columns.map(({ property }) => {
    if (property === 'name')
      return filtered.value.length === props.materials.length ? '合计' : '筛选小计';
    if (property === 'amount') return money(amount);
    if (property === 'share') return ratio === null ? '—' : share.format(ratio);
    return '';
  });
}
function hasIssues(row: CostGroup) {
  return row.lines.length > 0;
}
const expandable = computed(() => filtered.value.filter(hasIssues).map((row) => row.id));
const expanded = ref(expandable.value.slice(0, 1));
const allExpanded = computed(
  () => expandable.value.length > 0 && expandable.value.every((id) => expanded.value.includes(id)),
);
watch([materialCode, materialName, batchCode, filter], () => {
  expanded.value =
    hasSearch.value || filter.value === 'missing' ? expandable.value : expandable.value.slice(0, 1);
});
function onExpand(_row: CostGroup, openRows: CostGroup[]) {
  expanded.value = openRows.map((row) => row.id);
}

type MaterialDetail =
  | { kind: 'additions'; material: CostGroup }
  | { kind: 'issue' | 'return'; no: string };
const titles = { additions: '追加需求明细', issue: '本任务领料明细', return: '本任务退料明细' };
const detail = ref<MaterialDetail>();
const orderLines = computed(() => {
  const selected = detail.value;
  if (!selected || selected.kind === 'additions') return [];
  return props.materials.flatMap((material) =>
    material.lines.flatMap((issue) =>
      (selected.kind === 'issue' ? [issue] : issue.returns)
        .filter((line) => line.orderNo === selected.no)
        .map((line) => ({ material, issue, quantity: line.quantity })),
    ),
  );
});
</script>

<template>
  <section aria-label="用料明细">
    <div class="detail-section-heading">
      <div class="detail-section-label">
        <strong>用料明细</strong>
        <small>{{ filtered.length }} 种物料</small>
        <small v-if="batchCode">匹配的批次已标出，物料小计含全部批次。核算按整张任务计算。</small>
        <small v-else-if="hasSearch || filter !== 'all'">核算按整张任务计算</small>
      </div>
      <div class="inline-actions">
        <el-radio-group
          v-model="filter"
          aria-label="用料情况"
          size="small"
        >
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="added">有追加</el-radio-button>
          <el-radio-button value="returned">有退料</el-radio-button>
          <el-radio-button value="pending">有待领</el-radio-button>
          <el-radio-button value="missing">缺少单价</el-radio-button>
        </el-radio-group>
        <el-button
          :disabled="!expandable.length"
          @click="expanded = allExpanded ? [] : expandable"
          >{{ allExpanded ? '收起全部批次' : '展开全部批次' }}</el-button
        >
      </div>
    </div>
    <div class="material-filters">
      <div>
        <label for="summary-material-code">物料编码</label>
        <el-input
          id="summary-material-code"
          v-model.trim="materialCode"
          clearable
          placeholder="可输入部分编码"
        />
      </div>
      <div>
        <label for="summary-material-name">物料名称</label>
        <el-input
          id="summary-material-name"
          v-model.trim="materialName"
          clearable
          placeholder="可输入部分名称"
        />
      </div>
      <div>
        <label for="summary-material-batch">库存批次</label>
        <el-input
          id="summary-material-batch"
          v-model.trim="batchCode"
          clearable
          placeholder="可输入部分批号"
        />
      </div>
      <el-button @click="resetFilters">重置筛选</el-button>
    </div>
    <el-table
      class="material-table"
      :data="filtered"
      row-key="id"
      :show-summary="filtered.length > 0"
      :summary-method="summary"
      :row-expandable="hasIssues"
      :expand-row-keys="expanded"
      :empty-text="hasSearch || filter !== 'all' ? '未找到符合条件的物料' : '暂无用料需求'"
      @expand-change="onExpand"
    >
      <el-table-column
        type="expand"
        width="44"
      >
        <template #default="{ row }: { row: CostGroup }">
          <div class="batches">
            <table :aria-label="row.name + '领退料明细'">
              <thead>
                <tr>
                  <th scope="col">库存批次</th>
                  <th scope="col">领料单号</th>
                  <th scope="col">退料单号</th>
                  <th
                    scope="col"
                    class="number"
                  >
                    已领
                  </th>
                  <th
                    scope="col"
                    class="number"
                  >
                    已退
                  </th>
                  <th
                    scope="col"
                    class="number"
                  >
                    净领
                  </th>
                  <th
                    scope="col"
                    class="price-source"
                  >
                    单价来源
                  </th>
                  <th
                    scope="col"
                    class="number"
                  >
                    采用单价
                  </th>
                  <th
                    scope="col"
                    class="number"
                  >
                    金额（元）
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="issue in row.lines"
                  :key="issue.id"
                >
                  <td :class="{ match: batchCode && containsText(issue.batchCode, batchCode) }">
                    {{ issue.batchCode }}
                  </td>
                  <td>
                    <button
                      class="text-action"
                      type="button"
                      @click="detail = { kind: 'issue', no: issue.orderNo }"
                    >
                      {{ issue.orderNo }}
                    </button>
                    <div class="secondary">明细 ID {{ issue.id }}</div>
                  </td>
                  <td>
                    <span v-if="!issue.returns.length">—</span>
                    <div
                      v-for="(entry, index) in issue.returns"
                      :key="index"
                    >
                      <button
                        class="text-action"
                        type="button"
                        @click="detail = { kind: 'return', no: entry.orderNo }"
                      >
                        {{ entry.orderNo }}
                      </button>
                      <span v-if="issue.returns.length > 1"
                        >（{{ formatQuantity(entry.quantity, row.unit) }}）</span
                      >
                    </div>
                  </td>
                  <td class="number">{{ formatQuantity(issue.quantity) }}</td>
                  <td class="number">{{ formatQuantity(issue.returned) }}</td>
                  <td class="number">{{ formatQuantity(issue.net) }}</td>
                  <td class="price-source">
                    <span v-if="!issue.net">—</span>
                    <span
                      v-else-if="issue.manualUnitPrice === null && issue.purchaseUnitPrice === null"
                    >
                      暂无可用单价
                    </span>
                    <span v-else-if="!canEdit">
                      {{ issue.source ? batchPriceSourceLabels[issue.source] : '未选来源' }}
                    </span>
                    <el-select
                      v-else
                      :model-value="issue.source ?? undefined"
                      placeholder="请选择来源"
                      :aria-label="
                        issue.orderNo +
                        ' ' +
                        issue.batchCode +
                        ' 领料明细 ID ' +
                        issue.id +
                        ' 单价来源'
                      "
                      :fit-input-width="false"
                      @update:model-value="emit('selectSource', issue, $event)"
                    >
                      <el-option
                        v-for="source in batchPriceSources"
                        :key="source"
                        :label="batchPriceSourceLabels[source]"
                        :value="source"
                        :disabled="issue.prices[source] === null"
                      >
                        {{ batchPriceSourceLabels[source] }}
                        <span class="option-price">{{
                          priceLabel(issue.prices[source], source, row.unit)
                        }}</span>
                      </el-option>
                    </el-select>
                  </td>
                  <td class="number">
                    <span v-if="!issue.net">—</span>
                    <span
                      v-else-if="issue.price === null"
                      class="pending"
                      >待定</span
                    >
                    <span v-else>{{ priceLabel(issue.price, issue.source, row.unit) }}</span>
                  </td>
                  <td class="number">{{ money(issue.amount) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="物料"
        prop="name"
        min-width="102"
      >
        <template #default="{ row }">
          {{ row.name }}
          <div class="secondary">{{ row.code }}</div>
        </template>
      </el-table-column>
      <el-table-column
        prop="unit"
        label="单位"
        width="60"
        align="center"
      />
      <el-table-column
        label="需求量"
        min-width="144"
        align="right"
      >
        <template #default="{ row }">
          {{ formatQuantity(row.demand) }}
          <div class="secondary">
            初始 {{ formatQuantity(row.demand - row.added) }} ·
            <button
              v-if="row.added"
              type="button"
              class="text-action"
              @click="detail = { kind: 'additions', material: row }"
            >
              追加 {{ formatQuantity(row.added) }}
            </button>
            <span v-else>追加 0</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column
        v-for="column in quantityColumns"
        :key="column.key"
        :label="column.label"
        :min-width="column.key === 'closed' ? 78 : 64"
        align="right"
      >
        <template #default="{ row }: { row: CostGroup }">
          <strong v-if="column.key === 'net'">{{ formatQuantity(row.net) }}</strong>
          <span
            v-else
            :class="{ pending: column.key === 'pending' && row.pending }"
            >{{ formatQuantity(row[column.key]) }}</span
          >
        </template>
      </el-table-column>
      <el-table-column
        prop="amount"
        label="材料费（元）"
        min-width="128"
        align="right"
      >
        <template #default="{ row }: { row: CostGroup }">
          <span
            v-if="row.amount === null"
            class="pending"
            >缺少单价</span
          >
          <template v-else>
            <strong>{{ money(row.amount) }}</strong>
            <div
              v-if="output"
              class="secondary"
            >
              {{ unitCost(row.amount, output) }} 元{{ outputUnit ? '/' + outputUnit : '' }}
            </div>
          </template>
        </template>
      </el-table-column>
      <el-table-column
        prop="share"
        label="成本占比"
        min-width="122"
        align="right"
      >
        <template #default="{ row }: { row: CostGroup }">
          <div
            v-if="row.share !== null"
            class="share"
          >
            <el-progress
              :percentage="100 * row.share"
              :show-text="false"
              :stroke-width="6"
            />
            <span>{{ share.format(row.share) }}</span>
          </div>
          <span v-else>—</span>
        </template>
      </el-table-column>
    </el-table>
    <RouteDialog
      v-if="detail"
      :model-value="true"
      :title="titles[detail.kind]"
      width="min(650px, calc(100% - 32px))"
      @update:model-value="detail = undefined"
    >
      <div class="detail-section-label">
        <strong v-if="detail.kind === 'additions'"
          >{{ detail.material.code }} / {{ detail.material.name }}</strong
        >
        <strong v-else>{{ detail.no }}</strong>
      </div>
      <el-table
        v-if="detail.kind === 'additions'"
        :data="detail.material.additions"
      >
        <el-table-column
          label="追加时间"
          width="180"
          ><template #default="{ row }">{{
            formatOrderTime(row.createdAt)
          }}</template></el-table-column
        >
        <el-table-column
          label="追加需求量"
          width="110"
          align="right"
        >
          <template #default="{ row }">{{
            formatQuantity(row.requestedQuantity, row.unit)
          }}</template>
        </el-table-column>
        <el-table-column
          prop="reason"
          label="追加原因"
          min-width="132"
        />
      </el-table>
      <el-table
        v-else
        :data="orderLines"
      >
        <el-table-column
          label="物料"
          min-width="136"
        >
          <template #default="{ row }">{{ row.material.code }} / {{ row.material.name }}</template>
        </el-table-column>
        <el-table-column
          prop="issue.batchCode"
          label="库存批次"
          min-width="104"
        />
        <el-table-column
          v-if="detail.kind === 'return'"
          prop="issue.orderNo"
          label="原领料单号"
          min-width="150"
        />
        <el-table-column
          prop="issue.id"
          label="领料明细 ID"
          min-width="108"
        />
        <el-table-column
          :label="detail.kind === 'issue' ? '领料量' : '退料量'"
          min-width="86"
          align="right"
        >
          <template #default="{ row }">{{
            formatQuantity(row.quantity, row.material.unit)
          }}</template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="detail = undefined">关闭</el-button>
      </template>
    </RouteDialog>
  </section>
</template>

<style scoped>
.inline-actions {
  gap: 8px;
}
.material-filters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
  gap: 10px 16px;
  padding: 0 16px 16px;
}
.material-filters > div {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  color: var(--el-text-color-regular);
}
.material-filters .el-button {
  justify-self: end;
}
@container (max-width: 760px) {
  .material-filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container (max-width: 480px) {
  .material-filters {
    grid-template-columns: minmax(0, 1fr);
  }
}
.material-table :deep(td.el-table__expanded-cell) {
  padding: 0;
}
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 18px;
}
.route-dialog-overlay .detail-section-label {
  margin-bottom: 12px;
}
.material-table :deep(.cell) {
  overflow-wrap: anywhere;
}
.material-table strong {
  color: var(--el-text-color-primary);
}
.pending {
  color: var(--el-color-warning-dark-2);
  font-weight: 600;
}
.batches {
  padding: 6px 0 8px 36px;
  overflow-x: auto;
  background: var(--el-fill-color-lighter);
  font-size: 13px;
}
.batches table {
  width: 100%;
  text-align: left;
  border-collapse: collapse;
}
.batches th,
.batches td {
  padding: 6px 8px;
  white-space: nowrap;
}
.batches td.number {
  max-width: 230px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.batches :is(th, td):last-child {
  padding-right: 16px;
}
.batches th {
  color: var(--el-text-color-secondary);
  font-weight: 500;
}
.batches td {
  border-top: 1px solid var(--el-border-color-lighter);
}
.number {
  text-align: right;
}
.price-source {
  width: 150px;
  text-align: center;
}
.price-source .el-select {
  min-width: 126px;
}
.option-price {
  margin-left: 12px;
  font-weight: 400;
}
.share {
  display: grid;
  grid-template-columns: 1fr 64px;
  align-items: center;
}
.match {
  font-weight: 600;
  color: var(--el-color-primary);
}
</style>
