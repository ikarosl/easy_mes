<script setup lang="ts">
import { computed, ref } from 'vue';
import { batchPriceSources } from '@mes/contracts/inventory';
import RouteDialog from '../../../components/RouteDialog.vue';
import { batchPriceSourceLabels } from '../../inventory/batch-pricing-presentation';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import { netIssued, type SummaryTask } from './summary-preview';

const props = defineProps<{ task: SummaryTask; output: number }>();
const materials = props.task.materials.filter((material) => material.issues.length);
const defaults = materials.map((item) => item.issues.map((issue) => issue.defaultSource));
const sources = ref(defaults.map((row) => [...row]));
const expanded = ref(materials.slice(0, 1).map((item) => item.code));
const changed = computed(() =>
  defaults.some((item, i) => item.some((value, j) => sources.value[i][j] !== value)),
);
function resetPrices() {
  sources.value = defaults.map((row) => [...row]);
}
function sumAmount(lines: { amount: number | null }[]) {
  let sum = 0;
  for (const line of lines) {
    if (line.amount === null) return null;
    sum += line.amount;
  }
  return sum;
}
function groupMaterials(beforeReturn = false) {
  return materials.map(({ code, name, unit, issues }, i) => {
    const lines = issues.map((issue, j) => {
      const source = sources.value[i][j];
      const price = issue.priceInCents[source];
      const net = beforeReturn ? issue.quantity : netIssued(issue);
      return {
        name,
        unit,
        batch: issue.batch,
        orderNo: issue.orderNo,
        net,
        prices: issue.priceInCents,
        source,
        price,
        amount: price === null ? null : price * net,
      };
    });
    return {
      code,
      name,
      unit,
      lines,
      net: lines.reduce((sum, line) => sum + line.net, 0),
      amount: sumAmount(lines),
    };
  });
}
type CostGroup = ReturnType<typeof groupMaterials>[number];
function onExpand(_row: CostGroup, open: CostGroup[]) {
  expanded.value = open.map((item) => item.code);
}
const rows = computed(() => groupMaterials());
const missing = computed(
  () => rows.value.flatMap((row) => row.lines).filter((line) => line.price === null).length,
);
const total = computed(() => sumAmount(rows.value));
const unitCost = computed(() =>
  total.value === null || !props.output ? null : total.value / props.output,
);
const mode = ref<'review' | 'estimate' | 'confirmed'>(props.task.review ? 'review' : 'estimate');
const showConfirm = ref(false);
const canEdit = computed(() => mode.value === 'estimate');
const showHistory = ref(false);
const history = ref<
  {
    time: string;
    total: number;
    output: number;
    lines: CostGroup['lines'];
  }[]
>([]);

// 第三张示例任务在首次保存核算结果后才退料。
if (props.task.review) {
  history.value.push({
    time: '2026-12-20 17:00:00',
    total: props.task.review.confirmedCents,
    output: props.output,
    lines: groupMaterials(true).flatMap((row) => row.lines),
  });
}
const previous = computed(() => history.value[0]);
const historyIndex = ref(0);
const selected = computed(() => history.value[historyIndex.value]);
const share = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 });

function money(cents: number | null, digits = 2) {
  return cents === null ? '—' : (cents / 100).toFixed(digits);
}
function difference(amount: number, previousTotal: number) {
  const delta = amount - previousTotal;
  if (!delta) return '无变化';
  return (delta > 0 ? '增加 ' : '减少 ') + money(Math.abs(delta)) + ' 元';
}
function confirmPreview() {
  if (total.value === null || !props.output) return;
  history.value.unshift({
    time: formatOrderTime(new Date().toISOString()),
    total: total.value,
    output: props.output,
    lines: rows.value.flatMap((row) => row.lines),
  });
  historyIndex.value = 0;
  mode.value = 'confirmed';
  showConfirm.value = false;
}
</script>

<template>
  <div class="cost-summary">
    <section
      class="summary-panel"
      aria-label="材料费试算"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>成品材料费</strong>
          <el-tag
            v-if="mode === 'review'"
            size="small"
            type="warning"
            >待复核</el-tag
          >
          <el-tag
            v-else-if="mode === 'confirmed'"
            size="small"
            type="success"
            >已保存</el-tag
          >
          <el-tag
            v-else
            size="small"
            >未保存</el-tag
          >
        </div>
        <div class="inline-actions">
          <el-button
            :disabled="!history.length"
            @click="showHistory = true"
            >核算历史（{{ history.length }}）</el-button
          >
          <el-button
            v-if="canEdit"
            type="primary"
            :disabled="unitCost === null"
            @click="showConfirm = true"
          >
            保存核算结果
          </el-button>
          <el-button
            v-else
            type="primary"
            plain
            @click="mode = 'estimate'"
            >重新核算</el-button
          >
        </div>
      </div>
      <dl>
        <div>
          <dt>材料费合计（元）</dt>
          <dd>{{ money(total) }}</dd>
        </div>
        <div>
          <dt>已确认产出（pcs）</dt>
          <dd>{{ output }}</dd>
        </div>
        <div>
          <dt>单件材料费（元/件）</dt>
          <dd>{{ money(unitCost, 4) }}</dd>
        </div>
      </dl>
      <div
        v-if="mode !== 'confirmed' && previous && total !== null"
        class="notice"
      >
        <span v-if="mode === 'review' && task.review">{{ task.review.change }}。</span>
        上次保存的材料费为 {{ money(previous.total) }} 元，本次试算{{
          difference(total, previous.total)
        }}。
      </div>
      <div
        v-if="missing || !output"
        class="notice"
      >
        <span v-if="missing">{{ missing }} 笔领料缺少单价，请核对单价来源。</span>
        <span v-if="!output">尚未登记产出，暂时无法计算单件材料费。</span>
      </div>
    </section>

    <section
      class="summary-panel"
      aria-label="材料费明细"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>材料费明细</strong>
          <small>按净领量试算</small>
        </div>
        <el-button
          v-if="canEdit"
          :disabled="!changed"
          @click="resetPrices"
          >恢复默认单价来源</el-button
        >
      </div>
      <el-table
        class="cost-table"
        :data="rows"
        row-key="code"
        :expand-row-keys="expanded"
        empty-text="暂无领料记录"
        @expand-change="onExpand"
      >
        <el-table-column
          type="expand"
          width="44"
        >
          <template #default="{ row, $index }: { row: CostGroup; $index: number }">
            <div class="batches">
              <table :aria-label="row.name + '批次单价'">
                <thead>
                  <tr>
                    <th>库存批次 / 领料单号</th>
                    <th>净领量</th>
                    <th>采购推算价（元）</th>
                    <th>手动单价（元）</th>
                    <th class="source">单价来源</th>
                    <th>金额（元）</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(line, index) in row.lines"
                    :key="line.orderNo + '/' + line.batch"
                  >
                    <td>
                      {{ line.batch }}
                      <div class="secondary">{{ line.orderNo }}</div>
                    </td>
                    <td>{{ formatQuantity(line.net, line.unit) }}</td>
                    <td :class="{ active: line.source === 'purchase' }">
                      {{ money(line.prices.purchase) }}
                    </td>
                    <td :class="{ active: line.source === 'manual' }">
                      {{ money(line.prices.manual) }}
                    </td>
                    <td class="source">
                      <el-select
                        v-if="canEdit"
                        v-model="sources[$index][index]"
                        :aria-label="line.batch + ' 单价来源'"
                      >
                        <el-option
                          v-for="source in batchPriceSources"
                          :key="source"
                          :label="batchPriceSourceLabels[source]"
                          :value="source"
                          :disabled="line.prices[source] === null"
                        />
                      </el-select>
                      <span v-else>{{ batchPriceSourceLabels[line.source] }}</span>
                    </td>
                    <td>{{ money(line.amount) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="物料"
          min-width="128"
        >
          <template #default="{ row }">
            {{ row.name }}
            <div class="secondary">{{ row.code }} · {{ row.lines.length }} 笔领料</div>
          </template>
        </el-table-column>
        <el-table-column
          label="净领量"
          align="right"
          min-width="100"
        >
          <template #default="{ row }">{{ formatQuantity(row.net, row.unit) }}</template>
        </el-table-column>
        <el-table-column
          label="材料费（元）"
          min-width="128"
          align="right"
        >
          <template #default="{ row }">
            <span
              v-if="row.amount === null"
              class="missing"
              >单价待定</span
            >
            <strong v-else>{{ money(row.amount) }}</strong>
          </template>
        </el-table-column>
        <el-table-column
          label="单件分摊（元/件）"
          min-width="154"
          align="right"
        >
          <template #default="{ row }">{{
            money(output && row.amount !== null ? row.amount / output : null, 4)
          }}</template>
        </el-table-column>
        <el-table-column
          label="成本占比"
          min-width="175"
          align="right"
        >
          <template #default="{ row }">
            <div
              v-if="total"
              class="share"
            >
              <el-progress
                :percentage="(100 * row.amount) / total"
                :show-text="false"
                :stroke-width="7"
              />
              <span>{{ share.format(row.amount / total) }}</span>
            </div>
            <span v-else>—</span>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <RouteDialog
      v-model="showHistory"
      title="核算历史"
      width="min(850px, calc(100% - 32px))"
    >
      <template v-if="selected">
        <div class="history-heading">
          <strong>{{ task.taskNo }} / {{ task.product }}</strong>
          <div class="inline-actions">
            <label for="cost-version">核算记录</label>
            <el-select
              id="cost-version"
              v-model="historyIndex"
            >
              <el-option
                v-for="(entry, index) in history"
                :key="history.length - index"
                :value="index"
                :label="'第 ' + (history.length - index) + ' 次 · ' + entry.time"
              />
            </el-select>
          </div>
        </div>
        <div class="history-values">
          <span
            >材料费合计 <strong>{{ money(selected.total) }}</strong> 元</span
          >
          <span>已确认产出 {{ selected.output }} pcs</span>
          <span>单件材料费 {{ money(selected.total / selected.output, 4) }} 元/件</span>
          <span v-if="history[historyIndex + 1]"
            >较上次{{ difference(selected.total, history[historyIndex + 1].total) }}</span
          >
        </div>
        <el-table :data="selected.lines">
          <el-table-column
            label="物料"
            prop="name"
            min-width="90"
          />
          <el-table-column
            label="库存批次 / 领料单号"
            min-width="162"
          >
            <template #default="{ row }"
              >{{ row.batch }}
              <div class="secondary">{{ row.orderNo }}</div></template
            >
          </el-table-column>
          <el-table-column
            label="净领量"
            min-width="82"
            align="right"
          >
            <template #default="{ row }">{{ formatQuantity(row.net, row.unit) }}</template>
          </el-table-column>
          <el-table-column
            label="单价来源"
            min-width="110"
            align="center"
          >
            <template #default="{ row }: { row: CostGroup['lines'][number] }">{{
              batchPriceSourceLabels[row.source]
            }}</template>
          </el-table-column>
          <el-table-column
            label="采用单价（元）"
            min-width="130"
            align="right"
          >
            <template #default="{ row }">{{ money(row.price) }}</template>
          </el-table-column>
          <el-table-column
            label="金额（元）"
            min-width="106"
            align="right"
          >
            <template #default="{ row }">{{ money(row.amount) }}</template>
          </el-table-column>
        </el-table>
      </template>
      <template #footer><el-button @click="showHistory = false">关闭</el-button></template>
    </RouteDialog>

    <RouteDialog
      v-model="showConfirm"
      title="保存核算结果"
      width="min(460px, calc(100% - 32px))"
    >
      <el-descriptions
        :column="1"
        border
      >
        <el-descriptions-item label="生产任务"
          >{{ task.taskNo }} / {{ task.product }}</el-descriptions-item
        >
        <el-descriptions-item label="材料费合计">{{ money(total) }} 元</el-descriptions-item>
        <el-descriptions-item label="已确认产出">{{ output }} pcs</el-descriptions-item>
        <el-descriptions-item label="单件材料费"
          >{{ money(unitCost, 4) }} 元/件</el-descriptions-item
        >
      </el-descriptions>
      <p>保存后将新增一条核算记录，已有核算记录保持不变。</p>
      <p class="secondary">当前为预览，刷新页面后恢复示例数据。</p>
      <template #footer>
        <el-button @click="showConfirm = false">取消</el-button>
        <el-button
          type="primary"
          @click="confirmPreview"
          >保存</el-button
        >
      </template>
    </RouteDialog>
  </div>
</template>

<style scoped>
.cost-summary {
  display: grid;
  gap: 16px;
}
dl {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 0 16px 20px;
}
dl > div + div {
  padding-left: 24px;
  border-left: 1px solid var(--el-border-color-lighter);
}
dt {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
dd {
  margin: 6px 0 0;
  font-size: 24px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
dl > div:last-child dd {
  color: var(--el-color-primary);
}
.notice {
  margin: 0 16px 16px;
  padding: 10px 12px;
  border-radius: 4px;
  background: var(--el-color-warning-light-9);
  line-height: 1.6;
}
.missing {
  color: var(--el-color-warning-dark-2);
}
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.cost-table :deep(td.el-table__expanded-cell) {
  padding: 0;
}
.batches {
  padding: 6px 0 8px 44px;
  background: var(--el-fill-color-lighter);
  font-size: 13px;
  overflow-x: auto;
}
.batches table {
  width: 100%;
  min-width: 740px;
  text-align: right;
  border-collapse: collapse;
}
.batches th,
.batches td {
  padding: 6px 12px;
}
.batches th {
  color: var(--el-text-color-secondary);
  font-weight: 500;
  white-space: nowrap;
}
.batches td {
  border-top: 1px solid var(--el-border-color-lighter);
}
.batches tr > :first-child {
  text-align: left;
}
.batches .source {
  width: 162px;
  text-align: center;
}
.active {
  color: var(--el-color-primary-dark-2);
  font-weight: 600;
}
.share {
  display: grid;
  grid-template-columns: 1fr 66px;
  align-items: center;
}
.history-heading,
.history-values {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 16px;
}
.history-heading .el-select {
  width: 252px;
}
.history-values {
  padding: 12px;
  background: var(--el-fill-color-lighter);
}
@container (max-width: 520px) {
  dl {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  dl > div + div {
    padding: 0;
    border: none;
  }
  dd {
    font-size: 20px;
  }
}
</style>
