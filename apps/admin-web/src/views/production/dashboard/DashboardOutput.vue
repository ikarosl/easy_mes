<template>
  <div class="chart-tools">
    <slot />
    <span class="legend"
      ><i class="actual" />已确认产出{{ commonUnit ? '（' + commonUnit + '）' : '' }}</span
    >
    <el-button
      class="refresh"
      size="small"
      :loading="read.state.loading"
      @click="load"
      >刷新</el-button
    >
  </div>
  <el-alert
    v-if="read.state.error"
    :title="read.state.error"
    type="error"
    :closable="false"
  />
  <div
    v-else
    v-loading="read.state.loading"
    :aria-busy="read.state.loading"
    class="charts"
  >
    <el-empty
      v-if="read.state.data && !read.state.data.items.length"
      description="所选日期内暂无已确认产出"
      :image-size="55"
    />
    <div
      v-else-if="items.length === 1"
      class="single"
    >
      <span>{{ items[0].label }}</span>
      <span>{{ items[0].productCode }} / {{ items[0].productName }}</span>
      <strong>{{ quantity(items[0].outputQuantity) }} {{ items[0].unit }}</strong>
    </div>
    <template v-else-if="items.length">
      <div class="plot-scroll">
        <div
          class="plot"
          :style="{ '--slot-count': items.length }"
        >
          <div
            v-for="item in items"
            :key="item.key"
            class="bar-group"
          >
            <div class="columns">
              <div
                class="column actual"
                :style="{ height: height(item.outputQuantity) }"
              >
                <span>{{ quantity(item.outputQuantity) }}</span>
              </div>
            </div>
            <div class="bar-label">
              <strong :title="item.label">{{ item.label.slice(5) }}</strong>
              <div class="bar-product">
                <span
                  class="bar-product-name"
                  :title="`${item.productCode} / ${item.productName}`"
                  >{{ item.productCode }}</span
                >
                <span
                  v-if="mixedUnits"
                  class="bar-unit"
                  >· {{ item.unit }}</span
                >
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
  <PaginationFooter
    v-if="(read.state.data?.total ?? 0) > pageSize"
    :total="read.state.data?.total ?? 0"
    :current-page="page"
    :page-size="pageSize"
    :show-page-size="false"
    layout="prev, pager, next"
    compact
    :disabled="read.state.loading"
    @page-change="changePage"
  />
  <p
    v-if="items.length && !read.state.error"
    class="hint"
  >
    按确认日期、登记时的产品和单位统计。<span v-if="mixedUnits">柱高仅在相同单位之间比较。</span>
  </p>
</template>
<script setup lang="ts">
import type {
  DashboardOutputItemPageDto,
  GetDashboardScheduleParams,
} from '../../../api/generated/api.schemas';
import { getDashboardOutput } from '../../../api/generated/production-dashboard';
import { computed, ref, watch } from 'vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useDashboardRead } from './use-dashboard-read';
import { quantity } from './dashboard-presentation';
const props = defineProps<{ query: GetDashboardScheduleParams }>();
const page = ref(1);
const pageSize = 6;
const read = useDashboardRead<DashboardOutputItemPageDto>({
  keepPreviousData: true,
});
const items = computed(() => read.state.data?.items ?? []);
const mixedUnits = computed(() => items.value.some((item) => item.unit !== items.value[0]?.unit));
const commonUnit = computed(() => (mixedUnits.value ? undefined : items.value[0]?.unit));
const maximum = computed(() => Math.max(1, ...items.value.map((item) => item.outputQuantity)));
function height(value: number): string {
  return `${(value / maximum.value) * 100}%`;
}
async function load(): Promise<void> {
  await read.load((signal) =>
    getDashboardOutput(
      { ...props.query, groupBy: 'day', page: page.value, pageSize },
      { signal, skipErrorHandling: true },
    ),
  );
}
function changePage(value: number): void {
  if (read.state.loading || value === page.value) return;
  page.value = value;
  void load();
}
watch(
  () => props.query,
  () => {
    page.value = 1;
    read.clear();
    void load();
  },
  { deep: true, immediate: true },
);
defineExpose({ refresh: load });
</script>
<style scoped>
.chart-tools,
.legend {
  display: flex;
  align-items: center;
  gap: 12px;
}
.chart-tools {
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.refresh {
  margin-left: auto;
}
.charts[aria-busy='true'] {
  min-height: 60px;
}
.single {
  display: flex;
  gap: 8px 16px;
  flex-wrap: wrap;
  padding: 12px;
  background: var(--el-fill-color-lighter);
  border-radius: 4px;
  align-items: center;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.single strong {
  color: var(--el-color-success-dark-2);
  margin-left: auto;
  font-size: 16px;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.legend {
  gap: 6px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.legend i {
  width: 14px;
  height: 10px;
  border-radius: 2px;
}
.plot-scroll {
  overflow-x: auto;
}
.plot {
  --plot-height: 96px;
  --value-label-space: 22px;
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--slot-count), minmax(0, 1fr));
  min-width: calc(66px * var(--slot-count));
  padding-top: var(--value-label-space);
}
.plot::before {
  content: '';
  position: absolute;
  inset: var(--value-label-space) 0 auto;
  height: var(--plot-height);
  box-sizing: border-box;
  border-bottom: 1px solid var(--el-border-color);
  pointer-events: none;
  background: repeating-linear-gradient(
    to top,
    transparent 0,
    transparent 30px,
    var(--el-border-color-lighter) 31px,
    transparent 32px
  );
}
.bar-group {
  min-width: 0;
  text-align: center;
}
.columns {
  height: var(--plot-height);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 10px;
}
.column {
  width: 32px;
  position: relative;
  border-radius: 4px 4px 0 0;
}
.column span {
  position: absolute;
  bottom: 100%;
  margin-bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 12px;
  white-space: nowrap;
}
.actual {
  background: var(--el-color-success);
}
.bar-label {
  display: grid;
  gap: 2px;
  padding: 8px 4px 0;
  font-size: 12px;
  line-height: 16px;
}
.bar-label strong,
.bar-product-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar-product {
  display: flex;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  color: var(--el-text-color-secondary);
}
.bar-unit {
  flex-shrink: 0;
  max-width: 50%;
  overflow-wrap: anywhere;
}
.hint {
  margin: 8px 0 0;
  line-height: 1.6;
}
</style>
