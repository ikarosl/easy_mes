<script setup lang="ts">
import { computed, ref } from 'vue';
import type { BatchPriceSource } from '@mes/contracts/inventory';
import RouteDialog from '../../../components/RouteDialog.vue';
import { batchPriceSourceLabels } from '../../inventory/batch-pricing-presentation';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import type { SummaryTask } from './summary-preview';
import { groupMaterials, money, sumAmount, type CostGroup } from './material-cost-preview';
import TaskMaterialSummary from './TaskMaterialSummary.vue';

const props = defineProps<{ task: SummaryTask; output: number }>();
const materials = props.task.materials;
const defaults = materials.map((item) => item.issues.map((issue) => issue.defaultSource));
const sources = ref(defaults.map((row) => [...row]));
const changed = computed(() =>
  defaults.some((item, i) => item.some((value, j) => sources.value[i][j] !== value)),
);
function resetPrices() {
  sources.value = defaults.map((row) => [...row]);
}
function selectSource(materialIndex: number, lineIndex: number, source: BatchPriceSource) {
  sources.value[materialIndex][lineIndex] = source;
}
const rows = computed(() => groupMaterials(materials, sources.value));
const missing = computed(() => rows.value.reduce((sum, row) => sum + row.missing, 0));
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
    lines: groupMaterials(materials, defaults, true).flatMap((row) => row.lines),
  });
}
const previous = computed(() => history.value[0]);
const historyIndex = ref(0);
const selected = computed(() => history.value[historyIndex.value]);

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
          <strong>核算状态</strong>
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
            v-if="canEdit"
            :disabled="!changed"
            @click="resetPrices"
            >恢复默认单价来源</el-button
          >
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
          <dt>订单数量（pcs）</dt>
          <dd>{{ formatQuantity(task.planned) }}</dd>
        </div>
        <div>
          <dt>已确认产出（pcs）</dt>
          <dd>{{ formatQuantity(output) }}</dd>
        </div>
        <div>
          <dt>材料费合计（元）</dt>
          <dd>{{ money(total) }}</dd>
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

    <TaskMaterialSummary
      class="summary-panel"
      :materials="rows"
      :total="total"
      :output="output"
      :can-edit="canEdit"
      @select-source="selectSource"
    />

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
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
.inline-actions {
  row-gap: 8px;
}
dl {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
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
.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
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
@container (max-width: 680px) {
  dl {
    grid-template-columns: repeat(2, minmax(0, 1fr));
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
