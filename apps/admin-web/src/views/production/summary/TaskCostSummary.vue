<script setup lang="ts">
import { computed, ref } from 'vue';
import type { BatchPriceSource } from '@mes/contracts/inventory';
import RouteDialog from '../../../components/RouteDialog.vue';
import { batchPriceSourceLabels } from '../../inventory/batch-pricing-presentation';
import { netIssued, type SummaryTask } from './summary-preview';

const props = defineProps<{ task: SummaryTask; output: number }>();
const priceSources: BatchPriceSource[] = ['purchase', 'manual'];
const lines = ref(
  props.task.materials.flatMap((material) =>
    material.issues.map((issue) => ({
      material,
      issue,
      net: netIssued(issue),
      source: issue.defaultSource,
    })),
  ),
);
const rows = computed(() =>
  lines.value.map((line) => {
    const price = line.issue.priceInCents[line.source];
    return { line, price, amount: price === null ? null : price * line.net };
  }),
);
const missing = computed(() => rows.value.filter((row) => row.amount === null).length);
const total = computed(() =>
  missing.value ? null : rows.value.reduce((sum, row) => sum + row.amount!, 0),
);
const unitCost = computed(() =>
  total.value === null || !props.output ? null : total.value / props.output,
);
const changed = computed(() =>
  lines.value.some((line) => line.source !== line.issue.defaultSource),
);
const mode = ref<'review' | 'estimate' | 'confirmed'>(props.task.review ? 'review' : 'estimate');
const showConfirm = ref(false);
const canEdit = computed(() => mode.value === 'estimate');

function money(cents: number | null, digits = 2) {
  return cents === null ? '—' : (cents / 100).toFixed(digits);
}
function resetPrices() {
  for (const line of lines.value) line.source = line.issue.defaultSource;
}
function confirmPreview() {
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
            >已确认（模拟）</el-tag
          >
          <el-tag
            v-else
            size="small"
            >试算中</el-tag
          >
        </div>
        <el-button
          v-if="canEdit"
          type="primary"
          :disabled="unitCost === null"
          @click="showConfirm = true"
        >
          模拟确认核算
        </el-button>
        <el-button
          v-else
          type="primary"
          plain
          @click="mode = 'estimate'"
          >重新试算</el-button
        >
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
        v-if="mode === 'review' && task.review"
        class="notice"
      >
        {{ task.review.change }}。上次确认的材料费为
        {{ money(task.review.confirmedCents) }} 元，当前按最新净领量试算。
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
        :data="rows"
        empty-text="暂无领料记录"
      >
        <el-table-column
          label="物料"
          min-width="112"
        >
          <template #default="{ row }">
            {{ row.line.material.name }}
            <div class="secondary">{{ row.line.material.code }}</div>
          </template>
        </el-table-column>
        <el-table-column
          label="库存批次 / 领料单号"
          min-width="162"
        >
          <template #default="{ row }">
            {{ row.line.issue.batch }}
            <div class="secondary">{{ row.line.issue.orderNo }}</div>
          </template>
        </el-table-column>
        <el-table-column
          label="净领量"
          align="right"
          min-width="88"
        >
          <template #default="{ row }">{{ row.line.net }} {{ row.line.material.unit }}</template>
        </el-table-column>
        <el-table-column
          label="单价来源"
          min-width="182"
        >
          <template #default="{ row }">
            <el-select
              v-if="canEdit"
              v-model="row.line.source"
              :aria-label="row.line.issue.batch + ' 单价来源'"
            >
              <el-option
                v-for="source in priceSources"
                :key="source"
                :label="batchPriceSourceLabels[source]"
                :value="source"
                :disabled="row.line.issue.priceInCents[source] === null"
              >
                {{ batchPriceSourceLabels[source] }}
                <span class="option-price">{{
                  row.line.issue.priceInCents[source] === null
                    ? '未定'
                    : money(row.line.issue.priceInCents[source]) + ' 元'
                }}</span>
              </el-option>
            </el-select>
            <span v-else>{{ batchPriceSourceLabels[row.line.source as BatchPriceSource] }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="采用单价（元）"
          min-width="138"
          align="right"
        >
          <template #default="{ row }">
            <span
              v-if="row.price === null"
              class="missing"
              >待定</span
            >
            <span v-else>{{ money(row.price) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="金额（元）"
          min-width="118"
          align="right"
        >
          <template #default="{ row }"
            ><strong>{{ money(row.amount) }}</strong></template
          >
        </el-table-column>
      </el-table>
    </section>

    <RouteDialog
      v-model="showConfirm"
      title="模拟确认核算"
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
      <p>仅预览确认后的页面，刷新后恢复示例数据。</p>
      <template #footer>
        <el-button @click="showConfirm = false">取消</el-button>
        <el-button
          type="primary"
          @click="confirmPreview"
          >模拟确认</el-button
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
.secondary,
.option-price {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.option-price {
  float: right;
  margin-left: 12px;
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
