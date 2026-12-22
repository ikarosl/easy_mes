<template>
  <section class="evidence-section">
    <header class="section-heading">
      <h3 class="section-title">单件刻码记录</h3>
      <span class="section-count"
        >已绑定 {{ card.activeItemMarkCount }} 件 · 已报废 {{ card.scrappedItemMarkCount }} 件</span
      >
    </header>
    <el-table
      class="evidence-table"
      v-loading="marks.loading.value"
      :data="marks.rows.value"
      :empty-text="marks.failed.value ? '刻码未加载，请刷新重试' : '暂无单件刻码'"
      row-key="id"
    >
      <el-table-column
        prop="markCode"
        label="单件刻码"
        min-width="155"
      />
      <el-table-column
        label="状态"
        min-width="100"
      >
        <template #default="{ row }"
          ><el-tag
            :type="itemMarkStatus(row.status).type"
            size="small"
            >{{ itemMarkStatus(row.status).label }}</el-tag
          ></template
        >
      </el-table-column>
      <el-table-column
        prop="personnelName"
        label="登记人"
        min-width="115"
      />
      <el-table-column
        label="登记时间"
        min-width="190"
        ><template #default="{ row }">{{ trackingTime(row.createdAt) }}</template></el-table-column
      >
      <el-table-column
        label="操作"
        width="128"
      >
        <template #default="{ row }"
          ><el-button
            type="primary"
            link
            @click="selectedMark = row"
            >查看变更记录</el-button
          ></template
        >
      </el-table-column>
    </el-table>
    <PaginationFooter
      v-if="marks.total.value || marks.failed.value"
      :total="marks.total.value"
      :current-page="marks.page.value"
      :page-size="marks.pageSize.value"
      :disabled="marks.loading.value"
      @page-change="marks.changePage"
      @update:page-size="marks.changePageSize"
    />
  </section>
  <section class="evidence-section">
    <header class="section-heading"><h3 class="section-title">工序流转记录</h3></header>
    <el-table
      class="evidence-table"
      :data="flow"
      row-key="stepId"
      empty-text="暂无工序及到站记录"
    >
      <el-table-column
        label="工序"
        min-width="155"
        ><template #default="{ row }"
          >{{ row.stepOrder }}. {{ row.stepName }}</template
        ></el-table-column
      >
      <el-table-column
        label="状态"
        min-width="116"
      >
        <template #default="{ row }"
          ><el-tag
            :type="row.type"
            size="small"
            >{{ row.label }}</el-tag
          ></template
        >
      </el-table-column>
      <el-table-column
        label="操作员"
        min-width="140"
        ><template #default="{ row }">{{
          trackingPersonnelLabel(row.visit?.operatorCode, row.visit?.operatorName)
        }}</template></el-table-column
      >
      <el-table-column
        label="投入量"
        min-width="90"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.visit?.inputQuantity ?? null)
        }}</template></el-table-column
      >
      <el-table-column
        label="报废量"
        min-width="90"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.visit?.scrapQuantity ?? null)
        }}</template></el-table-column
      >
      <el-table-column
        label="复点增减"
        min-width="95"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.visit?.adjustmentQuantity ?? null)
        }}</template></el-table-column
      >
      <el-table-column
        label="报工量"
        min-width="115"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.visit?.reportedQuantity ?? null)
        }}</template></el-table-column
      >
      <el-table-column
        label="到站组长 / 到站时间"
        min-width="180"
      >
        <template #default="{ row }">
          {{ trackingPersonnelLabel(row.visit?.personnelCode, row.visit?.personnelName) }}
          <div
            v-if="row.visit"
            class="record-meta"
          >
            {{ trackingTime(row.visit.arrivedAt) }}
          </div>
        </template>
      </el-table-column>
      <el-table-column
        label="报工组长 / 完成时间"
        min-width="180"
      >
        <template #default="{ row }">
          {{ trackingPersonnelLabel(row.visit?.reportLeaderCode, row.visit?.reportLeaderName) }}
          <div
            v-if="row.visit?.completedAt"
            class="record-meta"
          >
            {{ trackingTime(row.visit.completedAt) }}
          </div>
        </template>
      </el-table-column>
    </el-table>
  </section>
  <section class="evidence-section">
    <div class="section-heading">
      <h3 class="section-title">
        异常与处理记录 <span class="section-count">{{ abnormalities.total.value }} 条</span>
      </h3>
      <el-button
        v-if="canReport"
        type="primary"
        plain
        :disabled="actionsDisabled || needsOperator"
        @click="$emit('report')"
        >上报异常</el-button
      >
    </div>
    <p
      v-if="canReport && !actionsDisabled && needsOperator"
      class="record-meta report-hint"
    >
      请先在生产工作台选择发现工序操作员。
    </p>
    <div
      v-loading="abnormalities.loading.value"
      class="abnormality-list"
    >
      <el-empty
        v-if="!abnormalities.rows.value.length"
        :image-size="50"
        :description="abnormalities.failed.value ? '异常未加载，请刷新重试' : '暂无异常记录'"
      />
      <article
        v-for="item in abnormalities.rows.value"
        :key="item.id"
        class="abnormality"
      >
        <div class="abnormality-heading">
          <div class="abnormality-status">
            <el-tag :type="item.resolution === 'scrap' ? 'danger' : 'success'">{{
              abnormalityResolutionLabels[item.resolution]
            }}</el-tag>
            <strong class="affected-quantity">{{
              item.quantity === 0
                ? '已撤销'
                : (item.resolution === 'scrap' ? '报废量 ' : '返修量 ') +
                  trackingQuantity(item.quantity)
            }}</strong>
          </div>
          <div
            v-if="item.resolution === 'scrap'"
            class="abnormality-actions"
          >
            <el-button
              type="primary"
              link
              @click="$emit('scrap', item, false)"
              >查看变更记录</el-button
            >
            <el-button
              v-if="
                canCorrectScrap &&
                !item.hasLaterCompletedVisit &&
                (!item.quantityBlockedReason ||
                  item.scrappedItemMarks.length ||
                  card.activeItemMarkCount)
              "
              type="primary"
              link
              :disabled="abnormalities.loading.value || abnormalities.failed.value"
              @click="$emit('scrap', item, true)"
              >更正报废</el-button
            >
          </div>
        </div>
        <div
          v-if="item.resolution === 'scrap'"
          class="record-meta"
        >
          {{
            item.quantity === 0
              ? '不计入报废量'
              : item.workReportId
                ? '在发现工序待报工时登记'
                : '未计入工序报工'
          }}
          <span v-if="item.hasLaterCompletedVisit"> · 后续工序已报工，不能更正这笔报废。</span>
          <span v-else-if="item.quantityBlockedReason"> · {{ item.quantityBlockedReason }}</span>
        </div>
        <div class="record-meta">
          发现工序 {{ item.taskStepName || '尚未到站' }}
          <span v-if="item.relatedTaskStepName"> · 关联工序 {{ item.relatedTaskStepName }}</span>
          · 发现工序操作员
          {{ trackingPersonnelLabel(item.operatorCode, item.operatorName) }} · 登记组长
          {{ trackingPersonnelLabel(item.personnelCode, item.personnelName) }} ·
          {{ trackingTime(item.createdAt) }}
        </div>
        <TrackingAbnormalityTags :labels="item.labels" />
        <div
          v-if="item.scrappedItemMarks.length"
          class="handling"
        >
          <div class="handling-heading"><strong>报废实物码</strong></div>
          <p class="description">{{ scrappedCodes(item) }}</p>
        </div>
      </article>
    </div>
    <PaginationFooter
      v-if="abnormalities.total.value || abnormalities.failed.value"
      :total="abnormalities.total.value"
      :current-page="abnormalities.page.value"
      :page-size="abnormalities.pageSize.value"
      :disabled="abnormalities.loading.value"
      @page-change="abnormalities.changePage"
      @update:page-size="abnormalities.changePageSize"
    />
  </section>
  <section class="evidence-section">
    <header class="section-heading"><h3 class="section-title">盘量变动记录</h3></header>
    <el-table
      class="evidence-table"
      v-loading="quantities.loading.value"
      :data="quantities.rows.value"
      :empty-text="quantities.failed.value ? '盘量变动未加载，请刷新重试' : '暂无盘量变动'"
      row-key="id"
    >
      <el-table-column
        label="变动"
        min-width="100"
        ><template #default="{ row }">{{ quantityChangeLabel(row) }}</template></el-table-column
      >
      <el-table-column
        label="变动前盘量"
        min-width="110"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.previousQuantity)
        }}</template></el-table-column
      >
      <el-table-column
        label="变动后盘量"
        min-width="110"
        align="right"
        ><template #default="{ row }">{{
          trackingQuantity(row.quantity)
        }}</template></el-table-column
      >
      <el-table-column
        prop="reason"
        label="原因"
        min-width="180"
        show-overflow-tooltip
      />
      <el-table-column
        prop="personnelName"
        label="登记组长"
        min-width="105"
      />
      <el-table-column
        label="登记时间"
        min-width="190"
        ><template #default="{ row }">{{ trackingTime(row.createdAt) }}</template></el-table-column
      >
    </el-table>
    <PaginationFooter
      v-if="quantities.total.value || quantities.failed.value"
      :total="quantities.total.value"
      :current-page="quantities.page.value"
      :page-size="quantities.pageSize.value"
      :disabled="quantities.loading.value"
      @page-change="quantities.changePage"
      @update:page-size="quantities.changePageSize"
    />
  </section>
  <TrackingItemMarkHistoryDrawer
    v-if="historyMark"
    :mark="historyMark"
    :scope="scope"
    :visible="visible"
    @close="selectedMark = undefined"
  />
</template>

<script setup lang="ts">
import { quantityChangeScenarioLabels } from '@mes/contracts/production';
import { computed, shallowRef } from 'vue';
import {
  listProductionTrackingAbnormalities,
  listProductionTrackingItemMarks,
  listProductionTrackingQuantityChanges,
} from '../../../api/generated/production-tracking';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TrackingAbnormalityTags from './TrackingAbnormalityTags.vue';
import TrackingItemMarkHistoryDrawer from './TrackingItemMarkHistoryDrawer.vue';
import {
  abnormalityResolutionLabels,
  itemMarkStatus,
  trackingCompletionLabel,
  trackingPersonnelLabel,
  trackingQuantity,
  trackingScrappedMarkCode,
  trackingTime,
} from './tracking-presentation';
import type {
  TrackingAbnormality,
  TrackingCard,
  TrackingItemMark,
  TrackingQuantityChange,
  TrackingStep,
} from './tracking-requests';
import { useTrackingRecords } from './use-tracking-records';

const props = defineProps<{
  card: TrackingCard;
  scope: WorkOrderPageScope;
  visible: boolean;
  steps: TrackingStep[];
  canReport?: boolean;
  canCorrectScrap: boolean;
  actionsDisabled: boolean;
}>();
defineEmits<{ report: []; scrap: [record: TrackingAbnormality, editable: boolean] }>();
const needsOperator = computed(() => {
  const { currentStepId, visits } = props.card;
  return Boolean(
    currentStepId && !visits.find((visit) => visit.stepId === currentStepId)?.operatorId,
  );
});
const selectedMark = shallowRef<TrackingItemMark>();
const common = {
  scope: props.scope,
  visible: () => props.visible,
  sourceKey: () => props.card.version,
};
const marks = useTrackingRecords({
  ...common,
  fetchPage: (page, pageSize, signal) =>
    listProductionTrackingItemMarks(
      { cardId: props.card.id, page, pageSize },
      { signal, skipErrorHandling: true },
    ),
});
const historyMark = computed(() => {
  const mark = selectedMark.value;
  return mark && (marks.rows.value.find(({ id }) => id === mark.id) ?? mark);
});
const abnormalities = useTrackingRecords({
  ...common,
  fetchPage: (page, pageSize, signal) =>
    listProductionTrackingAbnormalities(
      props.card.id,
      { page, pageSize },
      { signal, skipErrorHandling: true },
    ),
});
const quantities = useTrackingRecords({
  ...common,
  fetchPage: (page, pageSize, signal) =>
    listProductionTrackingQuantityChanges(
      props.card.id,
      { page, pageSize },
      { signal, skipErrorHandling: true },
    ),
});

function refresh(): void {
  void marks.refresh();
  void abnormalities.refresh();
  void quantities.refresh();
}
defineExpose({ refresh });

function scrappedCodes(row: TrackingAbnormality): string {
  return row.scrappedItemMarks.map(trackingScrappedMarkCode).join('、') || '—';
}

function quantityChangeLabel(row: TrackingQuantityChange): string {
  return quantityChangeScenarioLabels[row.scenario];
}

const flow = computed(() => {
  const visits = new Map(props.card.visits.map((visit) => [visit.stepId, visit]));
  const steps = props.card.visits.map(({ stepId, stepOrder, stepName }) => ({
    stepId,
    stepOrder,
    stepName,
  }));
  if (props.card.status === 'in_progress' || props.card.status === 'unused') {
    for (const step of props.steps) {
      if (step.enabled && !visits.has(step.id))
        steps.push({ stepId: step.id, stepOrder: step.stepOrder, stepName: step.stepName });
    }
  }
  return steps.map((step) => {
    const visit = visits.get(step.stepId);
    if (visit?.completedAt)
      return {
        ...step,
        visit,
        label: trackingCompletionLabel(visit.completionKind),
        type: visit.completionKind === 'scrapped' ? 'danger' : 'success',
      };
    if (!visit) return { ...step, visit, label: '未到站', type: 'info' };
    if (props.card.status === 'voided') return { ...step, visit, label: '已到站', type: 'info' };
    return { ...step, visit, label: '待报工', type: 'primary' };
  });
});
</script>

<style scoped>
.section-heading,
.abnormality-heading,
.abnormality-status,
.abnormality-actions,
.handling-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.section-heading,
.abnormality-heading {
  justify-content: space-between;
}
.evidence-section {
  min-width: 0;
}
.section-title {
  margin: 0 0 12px;
  color: var(--el-text-color-primary);
  font-size: 16px;
  font-weight: 600;
  line-height: 1.6;
}
.section-heading {
  margin-bottom: 12px;
}
.section-heading .section-title {
  margin-bottom: 0;
}
.section-count {
  margin-left: 6px;
  color: var(--el-text-color-regular);
  font-size: 12px;
  font-weight: 400;
}
.evidence-table {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.evidence-table :deep(.el-table__header th) {
  background: var(--el-fill-color-light);
}
.abnormality-list {
  display: grid;
  gap: 12px;
}
.abnormality {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.abnormality-heading {
  margin-bottom: 8px;
}
.record-meta {
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.report-hint {
  margin: 0 0 12px;
}
.affected-quantity {
  color: var(--el-text-color-primary);
  font-size: 14px;
}
.description {
  margin: 8px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
}
.handling {
  display: grid;
  gap: 8px;
  margin-top: 12px;
  padding: 12px;
  border-left: 2px solid var(--el-border-color);
  background: var(--el-fill-color-lighter);
}
.handling-heading {
  gap: 4px 12px;
}
.handling-heading > strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
}
.handling .description {
  margin: 0;
}
</style>
