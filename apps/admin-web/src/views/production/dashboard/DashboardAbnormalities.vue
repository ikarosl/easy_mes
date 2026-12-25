<template>
  <div class="tools">
    <slot />
    <el-radio-group
      v-model="groupBy"
      aria-label="异常排行分组"
      size="small"
      ><el-radio-button
        v-for="value in dashboardAbnormalityGroups"
        :key="value"
        :value="value"
        >{{ abnormalityLabels[value] }}</el-radio-button
      ></el-radio-group
    >
    <span
      v-if="read.state.data && !read.state.error"
      class="count"
    >
      有效随盘异常 {{ read.state.data.abnormalityCount }} 条
    </span>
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
    class="chart"
  >
    <el-empty
      v-if="read.state.data && !read.state.data.items.length"
      description="当前范围暂无有效异常记录"
      :image-size="55"
    />
    <button
      v-for="(item, index) in visibleItems"
      :key="item.key"
      type="button"
      class="bar-row"
      :aria-label="`查看${item.label}的异常明细，${item.count} ${unit}`"
      :disabled="read.state.loading"
      @click="openDetails(item)"
    >
      <span class="rank">{{ rankOffset + index + 1 }}</span>
      <span
        class="label"
        :title="item.label"
        >{{ item.label }}</span
      ><span class="bar-track"
        ><span
          class="bar"
          :style="{ width: `${(item.count / maximum) * 100}%` }" /></span
      ><strong>{{ item.count }} {{ unit }}</strong>
    </button>
  </div>
  <button
    v-if="!read.state.error && total > previewSize"
    type="button"
    class="text-action toggle"
    :aria-expanded="expanded"
    :disabled="read.state.loading"
    @click="toggleList"
  >
    {{ expanded ? '收起' : `查看全部（${total} 项）` }}
  </button>
  <PaginationFooter
    v-if="expanded && total > pageSize && !read.state.error"
    :total="total"
    total-suffix="项"
    :current-page="page"
    :page-size="pageSize"
    :show-page-size="false"
    layout="prev, pager, next"
    compact
    :disabled="read.state.loading"
    @page-change="changePage"
  />
  <p
    v-if="total && !read.state.error"
    class="hint"
  >
    {{
      groupBy === 'reason'
        ? '按登记日期统计，每个标签分别计次，次数不等于不良件数。'
        : '按登记日期统计异常条数，同名发现工序合并，未指定工序的单列。'
    }}已撤销的报废不计入。
  </p>
  <RouteDialog
    v-model="detailsOpen"
    :title="`异常明细 · ${detailLabel}`"
    width="min(1080px, calc(100% - 32px))"
  >
    <el-alert
      v-if="details.state.error"
      :title="details.state.error"
      type="error"
      :closable="false"
      ><el-button
        link
        @click="loadDetails"
        >重试</el-button
      ></el-alert
    >
    <el-table
      v-else
      v-loading="details.state.loading"
      :data="details.state.data?.items ?? []"
      ><el-table-column
        prop="taskNo"
        label="任务"
        min-width="170"
      /><el-table-column
        prop="cardNo"
        label="追踪卡号"
        min-width="180"
      /><el-table-column
        label="发现工序"
        min-width="100"
        ><template #default="{ row }">{{ row.stepName ?? '未指定工序' }}</template></el-table-column
      >
      <el-table-column
        label="登记时间"
        width="170"
      >
        <template #default="{ row }">{{ formatBeijingDateTime(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column
        prop="description"
        label="处理结果和异常标签"
        min-width="220"
        show-overflow-tooltip
      /><el-table-column
        v-if="canTrace"
        label="操作"
        width="80"
        ><template #default="{ row }"
          ><el-button
            link
            type="primary"
            @click="trace(row)"
            >查看</el-button
          ></template
        ></el-table-column
      ></el-table
    >
    <PaginationFooter
      :total="details.state.data?.total ?? 0"
      :current-page="detailPage"
      :page-size="detailPageSize"
      :show-page-size="false"
      compact
      :disabled="details.state.loading"
      @page-change="changeDetailPage"
    />
  </RouteDialog>
</template>
<script setup lang="ts">
import { formatBeijingDateTime } from '@mes/utils';
import type {
  DashboardAbnormalityDetailDto,
  DashboardAbnormalityDetailPageDto,
  DashboardAbnormalityItemDto,
  DashboardAbnormalityItemPageDto,
  GetDashboardAbnormalitiesGroupBy,
  GetDashboardAbnormalityDetailsParams,
  GetDashboardScheduleParams,
} from '../../../api/generated/api.schemas';
import {
  getDashboardAbnormalities,
  getDashboardAbnormalityDetails,
} from '../../../api/generated/production-dashboard';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useAuthStore } from '../../../stores/auth';
import { dashboardAbnormalityGroups, trackingPermissions } from '@mes/contracts/production';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useDashboardRead } from './use-dashboard-read';
const props = defineProps<{ query: GetDashboardScheduleParams }>();
const abnormalityLabels = { reason: '按原因', step: '按工序' };
const groupBy = ref<GetDashboardAbnormalitiesGroupBy>('reason');
const unit = computed(() => (groupBy.value === 'reason' ? '次' : '条'));
const page = ref(1);
const expanded = ref(false);
const previewSize = 5;
const pageSize = 10;
const detailPageSize = 10;
const read = useDashboardRead<DashboardAbnormalityItemPageDto>({ keepPreviousData: true });
const total = computed(() => read.state.data?.total ?? 0);
const rankOffset = computed(() => ((read.state.data?.page ?? 1) - 1) * pageSize);
const visibleItems = computed(() => {
  const items = read.state.data?.items ?? [];
  return expanded.value ? items : items.slice(0, previewSize);
});
const router = useRouter();
const auth = useAuthStore();
const canTrace = computed(() => auth.hasPermission(trackingPermissions.view));
const details = useDashboardRead<DashboardAbnormalityDetailPageDto>({
  keepPreviousData: true,
});
const detailsOpen = ref(false);
const detailLabel = ref('');
const detailPage = ref(1);
const detailQuery = ref<GetDashboardAbnormalityDetailsParams>();
function openDetails(item: DashboardAbnormalityItemDto): void {
  details.clear();
  detailQuery.value = { ...props.query, groupBy: groupBy.value, groupKey: item.key };
  detailLabel.value = item.label;
  detailPage.value = 1;
  detailsOpen.value = true;
  void loadDetails();
}
async function loadDetails(): Promise<void> {
  if (!detailQuery.value || !detailsOpen.value) return;
  const query = { ...detailQuery.value, page: detailPage.value, pageSize: detailPageSize };
  await details.load((signal) =>
    getDashboardAbnormalityDetails(query, { signal, skipErrorHandling: true }),
  );
}
function changeDetailPage(value: number): void {
  if (details.state.loading || value === detailPage.value) return;
  detailPage.value = value;
  void loadDetails();
}
function trace(row: DashboardAbnormalityDetailDto): void {
  void router.push({
    name: 'production-tracking',
    query: { taskId: row.taskId, cardId: row.cardId },
  });
}
watch(detailsOpen, (open) => {
  if (!open) details.clear();
});
const maximum = computed(() =>
  Math.max(1, ...(read.state.data?.items.map((item) => item.count) ?? [])),
);
async function load(): Promise<void> {
  await read.load((signal) =>
    getDashboardAbnormalities(
      { ...props.query, groupBy: groupBy.value, page: page.value, pageSize },
      { signal, skipErrorHandling: true },
    ),
  );
}
function changePage(value: number): void {
  if (read.state.loading || value === page.value) return;
  page.value = value;
  void load();
}
function toggleList(): void {
  expanded.value = !expanded.value;
  if (page.value !== 1) {
    read.clear();
    changePage(1);
  }
}
watch(
  [() => props.query, groupBy],
  () => {
    page.value = 1;
    expanded.value = false;
    read.clear();
    void load();
  },
  { deep: true, immediate: true },
);
defineExpose({ refresh: load });
</script>
<style scoped>
.tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 12px;
}
.count {
  color: var(--el-text-color-regular);
  font-size: 13px;
}
.refresh {
  margin-left: auto;
}
.chart {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.chart[aria-busy='true'] {
  min-height: 60px;
}
.bar-row {
  display: grid;
  width: 100%;
  background: transparent;
  border: 0;
  padding: 6px 0;
  color: inherit;
  cursor: pointer;
  grid-template-columns: 2em minmax(0, 32%) 1fr minmax(4em, max-content);
  gap: 8px;
  align-items: center;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  text-align: left;
}
.bar-row:hover .label,
.bar-row:focus-visible .label {
  color: var(--el-color-primary);
}
.rank {
  color: var(--el-text-color-secondary);
  text-align: center;
}
.label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar-track {
  min-width: 0;
  background: var(--el-fill-color-light);
  border-radius: 3px;
}
.bar {
  display: block;
  background: var(--el-color-warning);
  height: 10px;
  border-radius: 3px;
}
.bar-row strong {
  text-align: right;
  font-weight: 500;
}
.toggle {
  margin-top: 8px;
  font-size: 13px;
}
.hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
</style>
