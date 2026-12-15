<template>
  <div class="tracking-page">
    <el-tabs
      :model-value="view"
      @tab-change="changeView"
    >
      <el-tab-pane
        label="追踪卡管理"
        name="cards"
      />
      <el-tab-pane
        label="报工历史"
        name="history"
      />
      <el-tab-pane
        label="报工汇总"
        name="summary"
      />
    </el-tabs>
    <KeepAlive>
      <ReportSummary
        v-if="view === 'summary'"
        :task-id="taskId"
        :task-label="taskLabel"
        @select-task="selectSummaryTask"
      />
    </KeepAlive>
    <section
      v-if="view !== 'summary'"
      class="panel query-panel"
    >
      <el-form
        :inline="true"
        class="query-form"
        @submit.prevent="search"
      >
        <el-form-item label="生产任务"
          ><TrackingCandidatePicker
            v-model="taskId"
            kind="task"
            :scope="scope"
            :known-label="taskLabel"
            @selected="selectTask"
        /></el-form-item>
        <template v-if="view === 'history'">
          <el-form-item label="报废情况">
            <el-select
              v-model="reportFilter.hasScrap"
              clearable
              placeholder="全部"
            >
              <el-option
                :value="true"
                label="有报废"
              />
              <el-option
                :value="false"
                label="无报废"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="报工方式">
            <el-select
              v-model="reportFilter.reportType"
              clearable
              placeholder="全部"
              @change="stepId = ''"
            >
              <el-option
                v-for="kind in reportTypes"
                :key="kind"
                :value="kind"
                :label="reportTypeLabels[kind]"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="工序"
            ><el-input
              v-model="reportFilter.stepKeyword"
              clearable
              placeholder="编码或名称"
              maxlength="100"
          /></el-form-item>
          <el-form-item label="操作员"
            ><el-input
              v-model="reportFilter.operatorKeyword"
              clearable
              placeholder="编号或姓名"
              maxlength="100"
          /></el-form-item>
          <el-form-item label="报工组长"
            ><el-input
              v-model="reportFilter.leaderKeyword"
              clearable
              placeholder="编号或姓名"
              maxlength="100"
          /></el-form-item>
          <el-form-item label="报工日期"
            ><el-date-picker
              v-model="reportDates"
              type="daterange"
              value-format="YYYY-MM-DD"
              start-placeholder="开始日期"
              end-placeholder="结束日期"
          /></el-form-item>
        </template>
        <el-form-item
          v-if="view === 'cards' || reportFilter.reportType === 'tracking' || stepId"
          label="站点"
          ><el-select
            v-model="stepId"
            clearable
            :disabled="!context || contextLoading"
            placeholder="全部站点"
            ><el-option
              v-for="step in context?.steps || []"
              :key="step.id"
              :label="`${step.stepOrder}. ${step.stepName}`"
              :value="step.id" /></el-select
        ></el-form-item>
        <el-form-item
          v-if="view === 'cards'"
          label="卡状态"
          ><el-select
            v-model="status"
            clearable
            placeholder="全部"
            ><el-option
              v-for="status in trackingCardStatuses"
              :key="status"
              :label="trackingCardStatusLabels[status]"
              :value="status" /></el-select
        ></el-form-item>
        <el-form-item
          v-if="view === 'cards'"
          label="随盘异常"
          ><el-select
            v-model="resolution"
            clearable
            placeholder="全部"
            ><el-option
              v-for="(label, status) in abnormalityResolutionLabels"
              :key="status"
              :label="label"
              :value="status" /></el-select
        ></el-form-item>
        <el-form-item
          v-if="view === 'cards'"
          label="追踪码"
          ><el-input
            v-model="keyword"
            clearable
            maxlength="150"
            placeholder="扫码枪 / 手输追踪码"
            @blur="normalizeKeyword"
        /></el-form-item>
        <el-form-item
          ><el-button
            type="primary"
            native-type="submit"
            :loading="loading"
            >查询</el-button
          ><el-button @click="resetQuery">重置</el-button></el-form-item
        >
      </el-form>
      <InlineHint v-if="view === 'cards'"
        >此处扫码仅查询。到站和确认报工在生产工作台办理。</InlineHint
      >
    </section>

    <section
      v-if="taskId && view === 'cards'"
      v-loading="contextLoading"
      class="panel overview-panel"
    >
      <el-alert
        v-if="contextError"
        :title="contextError"
        type="error"
        :closable="false"
        show-icon
      />
      <template v-if="context">
        <div class="section-heading">
          <div class="task-heading">
            <strong>{{ context.task.taskNo }}</strong
            ><span>{{ context.task.productName }}</span
            ><el-tag :type="taskStatusMeta(context.task.status).type">{{
              taskStatusMeta(context.task.status).label
            }}</el-tag>
          </div>
          <el-button
            v-if="context.task.status !== 'draft' && canOpenWorkbench"
            type="primary"
            plain
            @click="openWorkbench"
            >打开生产工作台</el-button
          >
        </div>
        <el-descriptions
          v-if="context.summary"
          :column="4"
          ><el-descriptions-item label="计划数量">{{
            trackingQuantity(context.task.plannedQuantity, context.task.unit)
          }}</el-descriptions-item
          ><el-descriptions-item label="有效追踪卡"
            >{{
              context.summary.totalCardCount - context.summary.voidedCardCount
            }}
            盘</el-descriptions-item
          ><el-descriptions-item label="已确认产出">{{
            trackingQuantity(context.summary.availableQuantity, context.task.unit)
          }}</el-descriptions-item
          ><el-descriptions-item label="随盘异常"
            >{{ context.summary.abnormalityCount }} 条</el-descriptions-item
          ><el-descriptions-item label="整盘报废"
            >{{ context.summary.scrappedCardCount }} 盘</el-descriptions-item
          ></el-descriptions
        >
        <el-alert
          v-if="context.task.status === 'draft'"
          title="任务草稿尚未下达，暂未生成工序或追踪卡；请在生产任务中下达后办理。"
          type="info"
          :closable="false"
        />
        <div
          v-else
          class="step-grid"
        >
          <button
            v-for="step in context.steps.filter(
              (item) => item.enabled || item.currentCardCount || item.completedCardCount,
            )"
            :key="step.id"
            type="button"
            class="step-card"
            :class="{ 'is-selected': stepId === step.id }"
            :aria-pressed="stepId === step.id"
            @click="selectStep(step.id)"
          >
            <div class="step-card-heading">
              <strong>{{ step.stepOrder }}. {{ step.stepName }}</strong
              ><el-tag
                v-if="!step.enabled"
                size="small"
                effect="plain"
                >已取消</el-tag
              >
            </div>
            <div class="step-metrics">
              <span
                >待报工 <strong>{{ step.currentCardCount }}</strong> 盘</span
              ><span
                >已完成 <strong>{{ step.completedCardCount }}</strong> 盘</span
              ><span
                >报工 <strong>{{ trackingQuantity(step.reportedQuantity) }}</strong></span
              >
            </div>
          </button>
        </div>
      </template>
    </section>

    <section
      v-if="view !== 'summary'"
      class="panel list-panel"
    >
      <TableToolbar>
        <template #tools>
          <el-button
            v-if="view === 'cards'"
            :disabled="!selectedCards.length || loading || failed || !!labelCards"
            @click="showLabels(selectedCards)"
            >打印所选（{{ selectedCards.length }}）</el-button
          >
          <el-button
            :icon="Refresh"
            text
            aria-label="刷新追踪记录"
            :loading="loading"
            @click="refresh"
            >刷新</el-button
          ></template
        ></TableToolbar
      >
      <el-alert
        v-if="failed"
        title="记录未加载，请刷新重试。"
        type="error"
        :closable="false"
        show-icon
      />
      <el-table
        v-if="view === 'cards'"
        ref="cardTable"
        v-loading="loading"
        :data="cards.rows.value"
        row-key="id"
        highlight-current-row
        :current-row-key="detail?.id"
        @row-click="openCard($event.id)"
        @selection-change="selectedCards = $event"
      >
        <el-table-column
          type="selection"
          width="48"
        />
        <el-table-column
          label="追踪卡 / 任务"
          min-width="215"
          ><template #default="{ row }"
            ><el-button
              link
              type="primary"
              @click.stop="openCard(row.id)"
              >{{ row.cardNo }}</el-button
            >
            <div class="secondary">{{ row.taskNo }}</div></template
          ></el-table-column
        >
        <el-table-column
          label="产品"
          min-width="170"
          ><template #default="{ row }"
            ><strong>{{ row.productName }}</strong>
            <div class="secondary">{{ row.productCode }}</div></template
          ></el-table-column
        >
        <el-table-column
          label="剩余盘量"
          width="100"
          align="right"
          ><template #default="{ row }">{{
            trackingQuantity(row.quantity, row.unit)
          }}</template></el-table-column
        >
        <el-table-column
          label="当前站点"
          min-width="150"
          ><template #default="{ row }">{{
            row.currentStepName || '尚未到站'
          }}</template></el-table-column
        >
        <el-table-column
          label="状态 / 异常"
          min-width="170"
          ><template #default="{ row }"
            ><el-tag :type="trackingCardStatus(row).type">{{
              trackingCardStatus(row).label
            }}</el-tag>
            <div
              v-if="row.abnormalityCount"
              class="secondary danger"
            >
              随盘异常 {{ row.abnormalityCount }} 条
            </div></template
          ></el-table-column
        >
        <el-table-column
          label="异常标签"
          min-width="240"
          ><template #default="{ row }"
            ><TrackingAbnormalityTags :labels="row.abnormalityLabels" /></template
        ></el-table-column>
        <el-table-column
          label="已确认产出"
          min-width="130"
          align="right"
          ><template #default="{ row }">{{ trackingOutputText(row) }}</template></el-table-column
        >
        <el-table-column
          prop="personnelName"
          label="建卡组长"
          min-width="110"
        />
        <el-table-column
          label="操作"
          width="270"
          fixed="right"
          ><template #default="{ row }"
            ><el-button
              link
              type="primary"
              @click.stop="openCard(row.id)"
              >查看详情</el-button
            ><el-button
              link
              type="primary"
              :disabled="!!labelCards"
              @click.stop="showLabels([row])"
              >标签 / 打印</el-button
            ><el-button
              v-if="canManage && canUseTrackingCard(row)"
              link
              type="primary"
              :disabled="!!detail"
              @click.stop="openCard(row.id, 'adjust')"
              >{{ trackingActionLabels.adjust }}</el-button
            ></template
          ></el-table-column
        >
      </el-table>
      <el-table
        v-else
        v-loading="loading"
        :data="reports.rows.value"
        row-key="id"
      >
        <el-table-column
          :label="auxiliaryOnly ? '生产任务' : '生产任务 / 追踪卡'"
          min-width="156"
        >
          <template #default="{ row }">
            <div>{{ row.taskNo }}</div>
            <el-button
              v-if="row.reportType === 'tracking'"
              link
              type="primary"
              @click="openCard(row.cardId)"
              >{{ row.cardNo }}</el-button
            >
          </template>
        </el-table-column>
        <el-table-column
          label="报工方式"
          width="98"
        >
          <template #default="{ row }: { row: ProductionReport }">{{
            reportTypeLabels[row.reportType]
          }}</template> </el-table-column
        ><el-table-column
          label="工序"
          min-width="126"
        >
          <template #default="{ row }">
            {{ row.stepOrder ? row.stepOrder + '. ' : '' }}{{ row.stepName }}
            <div class="secondary">{{ row.stepCode }}</div>
          </template> </el-table-column
        ><el-table-column
          label="操作员"
          min-width="135"
          ><template #default="{ row }">{{
            trackingPersonnelLabel(row.operatorCode, row.operatorName)
          }}</template></el-table-column
        ><el-table-column
          label="投入量"
          min-width="90"
          align="right"
          ><template #default="{ row }">{{
            trackingQuantity(row.inputQuantity ?? null)
          }}</template></el-table-column
        >
        <el-table-column
          label="报废量"
          min-width="90"
          align="right"
          ><template #default="{ row }">{{
            trackingQuantity(row.scrapQuantity ?? null)
          }}</template></el-table-column
        >
        <el-table-column
          label="复点增减"
          min-width="95"
          align="right"
          ><template #default="{ row }">{{
            trackingQuantity(row.adjustmentQuantity ?? null)
          }}</template></el-table-column
        >
        <el-table-column
          label="报工量"
          width="110"
          align="right"
        >
          <template #default="{ row }">{{ trackingQuantity(row.reportedQuantity) }}</template>
        </el-table-column>
        <el-table-column
          label="报工组长"
          min-width="135"
          ><template #default="{ row }">{{
            trackingPersonnelLabel(row.reportLeaderCode, row.reportLeaderName)
          }}</template></el-table-column
        ><el-table-column
          v-if="!auxiliaryOnly"
          label="报工结果"
          min-width="110"
          ><template #default="{ row }">{{
            trackingCompletionLabel(row.completionKind)
          }}</template></el-table-column
        ><el-table-column
          v-if="!auxiliaryOnly"
          label="到站时间"
          min-width="180"
          ><template #default="{ row }">{{
            row.reportType === 'tracking' ? trackingTime(row.arrivedAt) : '—'
          }}</template></el-table-column
        ><el-table-column
          label="报工时间"
          min-width="180"
          ><template #default="{ row }">{{
            trackingTime(row.completedAt)
          }}</template></el-table-column
        >
        <el-table-column
          label="操作"
          width="132"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              type="primary"
              link
              v-if="row.reportType === 'tracking'"
              @click="openOperatorCorrection(row)"
              >{{ canOperate && row.canCorrectOperator ? '更正操作员' : '查看更正记录' }}</el-button
            >
            <el-button
              v-else
              type="primary"
              link
              @click="auxiliaryReport = row"
              >{{ canOperate && canCorrectAuxiliary(row) ? '更正报工' : '查看更正记录' }}</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        :total="current.total.value"
        :current-page="current.page.value"
        :page-size="current.pageSize.value"
        :disabled="loading"
        @page-change="changePage"
        @update:page-size="changePageSize"
      />
    </section>

    <TrackingCardDetailDialog
      v-if="detail"
      :key="detail.id"
      :card-id="detail.id"
      :scope="scope"
      :visible="active"
      :workbench="context"
      :can-manage="canManage"
      :can-operate="canOperate"
      :can-correct-scrap="canOperate"
      :initial-action="detail.action"
      route-name="production-tracking"
      @close="closeDetail"
      @settings="printerSettings = true"
    />
    <AuxiliaryCorrectionDialog
      v-if="auxiliaryReport"
      :report="auxiliaryReport"
      :scope="scope"
      :visible="active"
      @close="auxiliaryReport = undefined"
    />
    <TrackingOperatorCorrectionDialog
      v-if="operatorReport"
      :key="operatorReport.id"
      :report="operatorReport"
      :scope="scope"
      :visible="active"
      @close="operatorReport = undefined"
      @saved="operatorReport = undefined"
    />
    <TrackingLabelDialog
      v-if="labelCards"
      :cards="labelCards"
      :visible="active"
      route-name="production-tracking"
      @update:visible="labelCards = undefined"
      @settings="printerSettings = true"
    />
    <LabelPrinterSettingsDialog
      :visible="active && printerSettings"
      @update:visible="printerSettings = $event"
    />
  </div>
</template>

<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue';
import {
  trackingCardStatuses,
  reportTypes,
  reportTypeLabels,
  trackingCardStatusLabels,
  trackingPermissions,
  workbenchPermissions,
} from '@mes/contracts/production';
import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  listProductionTrackingCards,
  listProductionTrackingReports,
} from '../../../api/generated/production-tracking';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import TableToolbar from '../../../components/TableToolbar.vue';
import LabelPrinterSettingsDialog from '../../../devices/label-printer/LabelPrinterSettingsDialog.vue';
import { useActivePageSerialScan } from '../../../devices/serial-scanner/use-active-page-serial-scan';
import { useAuthStore } from '../../../stores/auth';
import { lastTaskChange } from '../tasks/task-changes';
import { taskStatusMeta } from '../tasks/task-presentation';
import ReportSummary from './ReportSummary.vue';
import TrackingAbnormalityTags from './TrackingAbnormalityTags.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingCardDetailDialog from './TrackingCardDetailDialog.vue';
import TrackingLabelDialog from './TrackingLabelDialog.vue';
import AuxiliaryCorrectionDialog from './AuxiliaryCorrectionDialog.vue';
import TrackingOperatorCorrectionDialog from './TrackingOperatorCorrectionDialog.vue';
import {
  abnormalityResolutionLabels,
  canUseTrackingCard,
  trackingActionLabels,
  trackingCardStatus,
  trackingCompletionLabel,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingOutputText,
  trackingTime,
  type TrackingCardAction,
} from './tracking-presentation';
import {
  lastTrackingChange,
  trackingIdPattern,
  useTrackingPageScope,
  type TrackingCardItem,
  useAuxiliaryCorrectionWindow,
  type AuxiliaryReport,
  type TrackingReport,
  type ProductionReport,
} from './tracking-requests';
import { useTrackingRecords } from './use-tracking-records';
import { useTrackingWorkbench } from './use-tracking-workbench';

defineOptions({ name: 'ProductionTrackingPage' });
const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const { scope, active } = useTrackingPageScope('production-tracking', trackingPermissions.view);
const canManage = computed(() => auth.hasPermission(trackingPermissions.manage));
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const canOpenWorkbench = computed(() => auth.hasPermission(workbenchPermissions.view));
const taskId = ref<string | null>(null);
const stepId = ref('');
const status = ref<(typeof trackingCardStatuses)[number] | ''>('');
const resolution = ref<keyof typeof abnormalityResolutionLabels | ''>('');
const keyword = ref('');
function trackingView(name: unknown): 'cards' | 'history' | 'summary' {
  return name === 'summary' || name === 'history' ? name : 'cards';
}
const view = ref(trackingView(route.query.view));
function changeView(name: string | number): void {
  if (name === view.value) return;
  void router.push({
    name: 'production-tracking',
    query: { view: name === 'cards' ? undefined : name, taskId: taskId.value ?? undefined },
  });
}
function selectSummaryTask(id?: string): void {
  void router.replace({ name: 'production-tracking', query: { view: 'summary', taskId: id } });
}
type ReportQuery = NonNullable<Parameters<typeof listProductionTrackingReports>[0]>;
const reportFilter = ref<ReportQuery>({});
const reportDates = ref<[string, string] | null>(null);
const appliedReports = shallowRef<ReportQuery>({});
const auxiliaryOnly = computed(() => appliedReports.value.reportType === 'auxiliary');
const {
  context,
  loading: contextLoading,
  error: contextError,
  refresh: refreshContext,
  taskLabel,
} = useTrackingWorkbench(taskId, scope, { includeSummary: true });
const cardTable = useTemplateRef<{ clearSelection: () => void }>('cardTable');
const selectedCards = shallowRef<TrackingCardItem[]>([]);
const labelCards = shallowRef<Pick<TrackingCardItem, 'id' | 'cardNo'>[]>();
const printerSettings = ref(false);
const detail = shallowRef<{ id: string; action?: TrackingCardAction }>();
const auxiliaryReport = shallowRef<AuxiliaryReport>();
const operatorReport = shallowRef<TrackingReport>();
const dialogOpen = computed(() =>
  Boolean(
    detail.value ||
    auxiliaryReport.value ||
    operatorReport.value ||
    labelCards.value ||
    printerSettings.value,
  ),
);

type Query = Omit<
  NonNullable<Parameters<typeof listProductionTrackingCards>[0]>,
  'page' | 'pageSize'
>;
const applied = shallowRef<Query>({});
const recordSource = {
  scope,
  visible: () => active.value,
  onError: (cause: unknown) => scope.showReadError(cause, true),
};
const cards = useTrackingRecords({
  ...recordSource,
  sourceKey: () => (view.value === 'cards' ? 'cards' : undefined),
  fetchPage: (page, pageSize, signal) =>
    listProductionTrackingCards(
      { ...applied.value, page, pageSize },
      { signal, skipErrorHandling: true },
    ),
});
const reports = useTrackingRecords({
  ...recordSource,
  sourceKey: () => (view.value === 'history' ? 'history' : undefined),
  fetchPage: (page, pageSize, signal) =>
    listProductionTrackingReports(
      { ...appliedReports.value, page, pageSize },
      { signal, skipErrorHandling: true },
    ),
});
const canCorrectAuxiliary = useAuxiliaryCorrectionWindow(() => reports.rows.value);
const current = computed(() => (view.value === 'cards' ? cards : reports));
const loading = computed(() => current.value.loading.value);
const failed = computed(() => current.value.failed.value);

function normalizeKeyword(): void {
  keyword.value = normalizeTrackingCardNo(keyword.value);
}
function clearSelection(): void {
  selectedCards.value = [];
  cardTable.value?.clearSelection();
}
function changePage(page: number): void {
  clearSelection();
  current.value.changePage(page);
}
function changePageSize(size: number): void {
  clearSelection();
  current.value.changePageSize(size);
}
function search(): void {
  applyFilters();
  const query =
    view.value === 'history'
      ? {
          view: 'history',
          ...appliedReports.value,
          hasScrap: appliedReports.value.hasScrap?.toString(),
        }
      : applied.value;
  const target = { name: 'production-tracking', query };
  lastLocation = router.resolve(target).fullPath;
  if (route.fullPath !== lastLocation) void router.replace(target);
}
function applyFilters(): void {
  appliedReports.value = {
    ...reportFilter.value,
    reportType: reportFilter.value.reportType || undefined,
    taskId: taskId.value ?? undefined,
    startDate: reportDates.value?.[0],
    endDate: reportDates.value?.[1],
    stepId: stepId.value || undefined,
  };
  normalizeKeyword();
  applied.value = {
    taskId: taskId.value ?? undefined,
    stepId: stepId.value || undefined,
    keyword: keyword.value || undefined,
    status: status.value || undefined,
    abnormalityResolution: resolution.value || undefined,
  };
  changePage(1);
}
function selectTask(): void {
  stepId.value = '';
  search();
}
function selectStep(id: string): void {
  stepId.value = stepId.value === id ? '' : id;
  search();
}
function resetQuery(): void {
  taskId.value = null;
  resetFilters();
}
function resetFilters() {
  reportFilter.value = {};
  reportDates.value = null;
  stepId.value = status.value = resolution.value = keyword.value = '';
  search();
}
function refresh(): void {
  clearSelection();
  void current.value.refresh();
  void refreshContext();
}
function openCard(id: string, action?: TrackingCardAction): void {
  if (!dialogOpen.value) detail.value = { id, action };
}
function openOperatorCorrection(report: TrackingReport): void {
  if (!dialogOpen.value) operatorReport.value = report;
}
function closeDetail(): void {
  if (!detail.value) return;
  detail.value = undefined;
  if (route.name === 'production-tracking' && route.query.cardId) {
    void router.replace({
      name: 'production-tracking',
      query: {
        ...route.query,
        cardId: undefined,
        action: undefined,
        quantityCorrection: undefined,
      },
    });
  }
}
function showLabels(items: TrackingCardItem[]): void {
  if (items.length && !dialogOpen.value)
    labelCards.value = items.map(({ id, cardNo }) => ({ id, cardNo }));
}
function openWorkbench(): void {
  void router.push({
    name: 'production-workbench',
    params: { panel: '' },
    query: { taskId: taskId.value ?? undefined, stepId: stepId.value || undefined },
  });
}

let lastLocation = '';
watch(
  [active, () => route.name, () => route.query, dialogOpen],
  () => {
    if (!active.value || route.name !== 'production-tracking' || dialogOpen.value) return;
    const query = route.query;
    const id = query.taskId ?? query.batchId;
    const step = query.stepId ?? query.stepRecordId;
    const card = query.cardId;
    if (route.fullPath === lastLocation) return;
    lastLocation = route.fullPath;
    taskId.value = typeof id === 'string' && trackingIdPattern.test(id) ? id : null;
    stepId.value = typeof step === 'string' && trackingIdPattern.test(step) ? step : '';
    view.value = trackingView(query.view);
    if (view.value === 'summary') {
      clearSelection();
      return;
    }
    keyword.value = typeof query.keyword === 'string' ? query.keyword : '';
    status.value = trackingCardStatuses.find((item) => item === query.status) ?? '';
    resolution.value =
      typeof query.abnormalityResolution === 'string' &&
      Object.hasOwn(abnormalityResolutionLabels, query.abnormalityResolution)
        ? (query.abnormalityResolution as keyof typeof abnormalityResolutionLabels)
        : '';
    reportFilter.value = {
      hasScrap: query.hasScrap === 'true' ? true : query.hasScrap === 'false' ? false : undefined,
      stepKeyword: typeof query.stepKeyword === 'string' ? query.stepKeyword : undefined,
      operatorKeyword:
        typeof query.operatorKeyword === 'string' ? query.operatorKeyword : undefined,
      leaderKeyword: typeof query.leaderKeyword === 'string' ? query.leaderKeyword : undefined,
      reportType:
        query.reportType === 'auxiliary' || query.reportType === 'tracking'
          ? query.reportType
          : undefined,
    };
    reportDates.value =
      typeof query.startDate === 'string' && typeof query.endDate === 'string'
        ? [query.startDate, query.endDate]
        : null;
    applyFilters();
    if (typeof card !== 'string' || !trackingIdPattern.test(card)) return;
    openCard(card, query.action === 'adjust' || query.quantityCorrection ? 'adjust' : undefined);
  },
  { immediate: true },
);

watch(lastTrackingChange, (change) => {
  if (!change) return;
  if (view.value === 'summary') {
    if (taskId.value === change.taskId) void refreshContext();
    return;
  }
  if (!applied.value.taskId || applied.value.taskId === change.taskId) refresh();
});
watch(lastTaskChange, (change) => {
  if (
    view.value === 'summary' ||
    !change ||
    (applied.value.taskId && applied.value.taskId !== change.taskId)
  )
    return;
  clearSelection();
  void current.value.refresh();
});
useActivePageSerialScan(
  () => active.value && scope.isCurrent() && view.value === 'cards' && !dialogOpen.value,
  [taskId, stepId],
  (code) => {
    keyword.value = code;
    search();
  },
);
</script>

<style scoped>
.tracking-page {
  display: grid;
  gap: 16px;
}
.tracking-page > :deep(.el-tabs) {
  min-width: 0;
  --el-tabs-header-height: 38px;
}
.tracking-page > :deep(.el-tabs > .el-tabs__header) {
  margin: 0;
}
.panel {
  min-width: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.query-panel,
.overview-panel {
  padding: 20px;
}
.query-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0 20px;
}
.query-form :deep(.el-form-item) {
  margin-right: 0;
}
.query-form :deep(.el-input),
.query-form :deep(.el-select) {
  width: 180px;
}
.query-form :deep(.remote-search-select) {
  width: 290px;
}
.section-heading,
.task-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.section-heading {
  justify-content: space-between;
  margin-bottom: 16px;
}
.task-heading strong {
  font-size: 16px;
}
.step-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
  margin-top: 8px;
}
.step-card {
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--el-bg-color);
  text-align: left;
  color: var(--el-text-color-primary);
  cursor: pointer;
  font: inherit;
}
.step-card:hover,
.step-card.is-selected {
  border-color: var(--el-color-primary);
}
.step-card.is-selected {
  background: var(--el-color-primary-light-9);
}
.step-card:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.step-card-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.step-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.step-metrics strong {
  color: var(--el-text-color-primary);
}
.list-panel {
  overflow: hidden;
}
.list-panel :deep(.el-table__header th) {
  background: var(--el-fill-color-light);
}
.secondary {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.danger {
  color: var(--el-color-danger);
}
</style>
