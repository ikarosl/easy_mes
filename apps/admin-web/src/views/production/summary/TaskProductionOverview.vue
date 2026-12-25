<script setup lang="ts">
import { computed, ref } from 'vue';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { SummaryTask } from './summary-preview';

const props = defineProps<{ task: SummaryTask; output: number }>();
const inbound = computed(() =>
  props.task.outputs.reduce((sum, row) => sum + (row.inboundNo ? row.quantity : 0), 0),
);
const quantities = computed(() => [
  { label: '订单数量', value: props.task.planned },
  { label: '已确认产出', value: props.output },
  { label: '已入库', value: inbound.value },
  { label: '待入库', value: props.output - inbound.value },
]);
const progress = computed(() => (props.output / props.task.planned) * 100);
const showOutputs = ref(false);
const filter = ref('all');
const outputs = computed(() =>
  props.task.outputs.filter(
    (item) => filter.value === 'all' || Boolean(item.inboundNo) === (filter.value === 'received'),
  ),
);
</script>

<template>
  <section
    class="summary-panel overview"
    aria-label="任务累计产出"
  >
    <dl>
      <div
        v-for="entry in quantities"
        :key="entry.label"
      >
        <dt>{{ entry.label }}</dt>
        <dd>{{ formatQuantity(entry.value) }} <small>pcs</small></dd>
      </div>
    </dl>
    <div class="progress">
      <div class="progress-label">
        <span>任务产出进度</span>
        <strong>{{ formatQuantity(progress) }}%</strong>
      </div>
      <el-progress
        aria-label="任务产出进度"
        :percentage="Math.min(progress, 100)"
        :show-text="false"
        :stroke-width="8"
      />
    </div>
    <el-button
      type="primary"
      link
      @click="showOutputs = true"
    >
      产出记录（{{ task.outputs.length }} 笔）
    </el-button>

    <el-drawer
      v-model="showOutputs"
      title="产出记录"
      size="min(960px, 100%)"
      :lock-scroll="false"
      :close-on-click-modal="false"
      modal-class="route-dialog-overlay"
      class="output-records"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>{{ task.taskNo }} / {{ task.product }}</strong>
          <small>共 {{ outputs.length }} 笔</small>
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
    </el-drawer>
  </section>
</template>

<style scoped>
:global(.output-records .el-drawer__header) {
  margin-bottom: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.detail-section-heading {
  margin: 0 0 12px;
}
.overview {
  display: grid;
  grid-template-columns: 1fr minmax(180px, 23%) auto;
  align-items: center;
  gap: 24px;
  margin-bottom: 14px;
  padding: 16px 20px;
}
dl {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  margin: 0;
}
dl > div + div {
  border-left: 1px solid var(--el-border-color-lighter);
  padding-left: 20px;
}
dt,
.progress-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
dd {
  margin: 4px 0 0;
  color: var(--el-text-color-primary);
  font-weight: 600;
  font-size: 23px;
}
dl > div:nth-child(2) dd {
  color: var(--el-color-primary);
}
dd small {
  color: var(--el-text-color-secondary);
  font-weight: normal;
  font-size: 13px;
}
.progress-label {
  display: flex;
  justify-content: space-between;
  margin-bottom: 10px;
}
.progress-label strong {
  color: var(--el-color-primary-dark-2);
}
@container (width < 815px) {
  .overview {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 14px;
  }
  dl {
    grid-column: 1 / -1;
  }
  dl > div + div {
    padding-left: 12px;
  }
  dd {
    font-size: 19px;
  }
}
@container (width < 440px) {
  dl {
    grid-template-columns: repeat(2, 1fr);
    row-gap: 12px;
  }
  dl > div:nth-child(odd) {
    padding-left: 0;
    border-left: none;
  }
}
</style>
