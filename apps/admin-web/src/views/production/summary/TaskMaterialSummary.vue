<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import { netIssued, type SummaryMaterial } from './summary-preview';

const props = defineProps<{ materials: SummaryMaterial[] }>();
const search = ref('');
const filter = ref<'all' | 'added' | 'returned' | 'pending'>('all');
const keyword = computed(() => search.value.trim().toLowerCase());
const rows = computed(() =>
  props.materials.map((material) => {
    const issued = material.issues.reduce((sum, issue) => sum + issue.quantity, 0);
    const net = material.issues.reduce((sum, issue) => sum + netIssued(issue), 0);
    return {
      ...material,
      added: material.additions?.reduce((sum, addition) => sum + addition.quantity, 0) ?? 0,
      issued,
      pending: material.demand - issued - material.closed,
      returned: issued - net,
      net,
    };
  }),
);
function matches(value: string) {
  return value.toLowerCase().includes(keyword.value);
}
const filtered = computed(() =>
  rows.value.filter(
    (row) =>
      (filter.value === 'all' || row[filter.value] > 0) &&
      (matches(row.name) || matches(row.code) || row.issues.some((issue) => matches(issue.batch))),
  ),
);
function hasIssues(row: SummaryMaterial) {
  return row.issues.length > 0;
}
const expandable = computed(() => filtered.value.filter(hasIssues).map((row) => row.code));
const expanded = ref(expandable.value.slice(0, 1));
const allExpanded = computed(
  () => expandable.value.length > 0 && expanded.value.length === expandable.value.length,
);
watch([keyword, filter], () => {
  expanded.value = keyword.value ? expandable.value : expandable.value.slice(0, 1);
});
function onExpand(_row: SummaryMaterial, openRows: SummaryMaterial[]) {
  expanded.value = openRows.map((row) => row.code);
}

type MaterialDetail =
  | { kind: 'additions'; material: SummaryMaterial }
  | { kind: 'issue' | 'return'; no: string };
const titles = { additions: '追加需求明细', issue: '领料单明细', return: '退料单明细' };
const detail = ref<MaterialDetail>();
const orderLines = computed(() => {
  const selected = detail.value;
  if (!selected || selected.kind === 'additions') return [];
  return props.materials.flatMap((material) =>
    material.issues.flatMap((issue) =>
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
        </el-radio-group>
        <label for="summary-material-filter">物料筛选</label>
        <el-input
          id="summary-material-filter"
          v-model="search"
          clearable
          placeholder="物料编码、名称或库存批次"
        />
        <el-button
          :disabled="!expandable.length"
          @click="expanded = allExpanded ? [] : expandable"
          >{{ allExpanded ? '收起全部批次' : '展开全部批次' }}</el-button
        >
      </div>
    </div>
    <el-table
      class="material-table"
      :data="filtered"
      row-key="code"
      :row-expandable="hasIssues"
      :expand-row-keys="expanded"
      :empty-text="keyword || filter !== 'all' ? '未找到符合条件的物料' : '暂无用料需求'"
      @expand-change="onExpand"
    >
      <el-table-column
        type="expand"
        width="44"
      >
        <template #default="{ row }: { row: SummaryMaterial }">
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
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="issue in row.issues"
                  :key="issue.orderNo + '/' + issue.batch"
                >
                  <td :class="{ match: keyword && matches(issue.batch) }">{{ issue.batch }}</td>
                  <td>
                    <button
                      class="text-action"
                      type="button"
                      @click="detail = { kind: 'issue', no: issue.orderNo }"
                    >
                      {{ issue.orderNo }}
                    </button>
                  </td>
                  <td>
                    <span v-if="!issue.returns.length">—</span>
                    <div
                      v-for="entry in issue.returns"
                      :key="entry.orderNo"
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
                  <td class="number">{{ formatQuantity(issue.quantity - netIssued(issue)) }}</td>
                  <td class="number">{{ formatQuantity(netIssued(issue)) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="物料"
        min-width="122"
      >
        <template #default="{ row }">
          {{ row.name }}
          <div class="secondary">{{ row.code }}</div>
        </template>
      </el-table-column>
      <el-table-column
        prop="unit"
        label="单位"
        width="72"
        align="center"
      />
      <el-table-column
        label="需求量"
        min-width="154"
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
        label="待领"
        min-width="90"
        align="right"
      >
        <template #default="{ row }">
          <span :class="{ pending: row.pending }">{{ formatQuantity(row.pending) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        label="已关闭"
        min-width="90"
        align="right"
      >
        <template #default="{ row }">{{ formatQuantity(row.closed) }}</template>
      </el-table-column>
      <el-table-column
        label="已领"
        min-width="90"
        align="right"
      >
        <template #default="{ row }">{{ formatQuantity(row.issued) }}</template>
      </el-table-column>
      <el-table-column
        label="已退"
        min-width="90"
        align="right"
      >
        <template #default="{ row }">{{ formatQuantity(row.returned) }}</template>
      </el-table-column>
      <el-table-column
        label="净领"
        min-width="92"
        align="right"
      >
        <template #default="{ row }"
          ><strong>{{ formatQuantity(row.net) }}</strong></template
        >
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
        <el-tag
          type="warning"
          size="small"
          >示例数据</el-tag
        >
      </div>
      <el-table
        v-if="detail.kind === 'additions'"
        :data="detail.material.additions"
      >
        <el-table-column
          prop="date"
          label="追加时间"
          width="160"
        />
        <el-table-column
          label="追加需求量"
          width="110"
          align="right"
        >
          <template #default="{ row }">{{
            formatQuantity(row.quantity, detail.material.unit)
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
          prop="issue.batch"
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
.el-input {
  width: 235px;
  max-width: 100%;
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
.material-table strong {
  color: var(--el-text-color-primary);
}
.pending {
  color: var(--el-color-warning-dark-2);
  font-weight: 600;
}
.batches {
  padding: 6px 0 8px 44px;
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
  padding: 7px 12px;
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
  width: 12%;
}
.match {
  font-weight: 600;
  color: var(--el-color-primary);
}
</style>
