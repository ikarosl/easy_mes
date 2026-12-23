<script setup lang="ts">
import { computed, ref } from 'vue';
import { previewReports, reportTotals, scrapRate } from './report-preview';
import type { SummaryTask } from './summary-preview';

const props = defineProps<{ task: SummaryTask }>();
const emit = defineEmits<{ showReports: [stepOrder: number] }>();
const steps = computed(() =>
  props.task.steps.map((name, index) => ({
    name,
    ...reportTotals(
      previewReports.filter(
        (row) => row.taskNo === props.task.taskNo && row.stepOrder === index + 1,
      ),
    ),
  })),
);
const maxReport = computed(() => Math.max(1, ...steps.value.map((s) => s.tracking + s.auxiliary)));
const filter = ref('all');
const outputs = computed(() =>
  props.task.outputs.filter(
    (item) => filter.value === 'all' || Boolean(item.inboundNo) === (filter.value === 'received'),
  ),
);
</script>

<template>
  <div class="overview">
    <section
      class="summary-panel"
      aria-label="工序报工"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>工序报工</strong>
          <small>{{ task.steps.length }} 道工序</small>
        </div>
        <div class="legend">
          <span>追踪卡报工</span>
          <span>辅助报工</span>
        </div>
      </div>
      <el-table :data="steps">
        <el-table-column
          label="工序"
          min-width="110"
        >
          <template #default="{ row, $index }">
            <span class="step-number">{{ $index + 1 }}</span>
            <button
              class="text-action"
              :aria-label="'查看第' + ($index + 1) + '道工序' + row.name + '的报工汇总'"
              @click="emit('showReports', $index + 1)"
            >
              {{ row.name }}
            </button>
          </template>
        </el-table-column>
        <el-table-column
          label="投入量"
          prop="input"
          min-width="78"
          align="right"
        />
        <el-table-column
          label="报废量"
          min-width="78"
          align="right"
        >
          <template #default="{ row }">
            <span :class="{ scrap: row.scrap }">{{ row.scrap }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="报废率"
          min-width="82"
          align="right"
        >
          <template #default="{ row }">{{ scrapRate(row.scrap, row.input) }}</template>
        </el-table-column>
        <el-table-column
          label="追踪卡报工"
          prop="tracking"
          min-width="108"
          align="right"
        />
        <el-table-column
          label="辅助报工"
          prop="auxiliary"
          min-width="96"
          align="right"
        />
        <el-table-column
          label="报工量"
          min-width="208"
          align="right"
        >
          <template #default="{ row }">
            <div class="reported">
              <div
                class="bar"
                aria-hidden="true"
              >
                <i :style="{ width: (row.tracking / maxReport) * 100 + '%' }" />
                <i :style="{ width: (row.auxiliary / maxReport) * 100 + '%' }" />
              </div>
              <strong>{{ row.tracking + row.auxiliary }}</strong>
            </div>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <section
      class="summary-panel"
      aria-label="产出记录"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>产出记录</strong>
          <small>{{ outputs.length }} 笔</small>
        </div>
        <el-radio-group
          v-model="filter"
          aria-label="入库状态"
          size="small"
        >
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="pending">待入库</el-radio-button>
          <el-radio-button value="received">已入库</el-radio-button>
        </el-radio-group>
      </div>
      <el-table
        :data="outputs"
        :empty-text="task.outputs.length ? '没有符合条件的产出记录' : '尚未登记产出'"
      >
        <el-table-column
          label="产出编号"
          prop="no"
          min-width="108"
        />
        <el-table-column
          label="来源"
          min-width="168"
        >
          <template #default="{ row }">{{ row.card ?? '手动登记' }}</template>
        </el-table-column>
        <el-table-column
          label="产出量"
          min-width="90"
          align="right"
        >
          <template #default="{ row }"
            ><strong>{{ row.quantity }}</strong> pcs</template
          >
        </el-table-column>
        <el-table-column
          label="登记时间"
          prop="time"
          min-width="155"
          align="center"
        />
        <el-table-column
          label="入库状态"
          min-width="94"
          align="center"
        >
          <template #default="{ row }">
            <el-tag
              :type="row.inboundNo ? 'success' : 'warning'"
              size="small"
            >
              {{ row.inboundNo ? '已入库' : '待入库' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="入库单号"
          min-width="135"
        >
          <template #default="{ row }">{{ row.inboundNo ?? '—' }}</template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<style scoped>
.overview {
  --auxiliary-color: #15ad98;
  display: grid;
  gap: 16px;
}
.legend {
  display: flex;
  gap: 16px;
  color: var(--el-text-color-regular);
  font-size: 13px;
}
.legend span::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
}
.legend span:first-child::before,
.bar i:first-child {
  background: var(--el-color-primary);
}
.legend span:last-child::before,
.bar i:last-child {
  background: var(--auxiliary-color);
}
.step-number {
  display: inline-block;
  width: 22px;
  margin-right: 10px;
  border-radius: 50%;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary-dark-2);
  font-size: 12px;
  line-height: 22px;
  text-align: center;
}
.scrap {
  color: var(--el-color-warning-dark-2);
  font-weight: 600;
}
.reported {
  display: grid;
  grid-template-columns: 1fr 44px;
  align-items: center;
  padding-left: 8px;
}
.bar {
  display: flex;
  overflow: hidden;
  height: 7px;
  border-radius: 5px;
  background: var(--el-fill-color);
}
.overview :deep(td.el-table__cell) {
  padding-block: 12px;
}
</style>
