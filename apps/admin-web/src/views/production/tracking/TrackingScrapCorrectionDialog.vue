<template>
  <RouteDialog
    :model-value="visible"
    :title="target.editable ? '更正报废' : '报废登记'"
    width="min(1160px, calc(100% - 32px))"
    body-class="detail-aside-dialog-body"
    :before-close="requestClose"
    :show-close="!submitting"
  >
    <DetailAsideLayout
      :main-min-width="520"
      :aside-min-width="280"
    >
      <div class="scrap-detail">
        <el-descriptions
          :column="2"
          border
        >
          <el-descriptions-item label="追踪卡">
            <strong>{{ basis?.card.cardNo ?? target.cardNo }}</strong>
          </el-descriptions-item>
          <template v-if="basis">
            <el-descriptions-item label="当前剩余盘量">
              {{ trackingQuantity(basis.card.quantity, basis.card.unit) }}
            </el-descriptions-item>
            <el-descriptions-item label="原报废量">
              <strong>{{ trackingQuantity(basis.record.quantity, basis.card.unit) }}</strong>
            </el-descriptions-item>
            <el-descriptions-item label="登记时间">
              {{ trackingTime(basis.record.createdAt) }}
            </el-descriptions-item>
            <el-descriptions-item label="发现工序">
              {{ basis.record.taskStepName || '尚未到站' }}
            </el-descriptions-item>
            <el-descriptions-item label="发现工序操作员">
              {{ trackingPersonnelLabel(basis.record.operatorCode, basis.record.operatorName) }}
            </el-descriptions-item>
            <el-descriptions-item
              label="原登记组长"
              :span="2"
            >
              {{ trackingPersonnelLabel(basis.record.personnelCode, basis.record.personnelName) }}
            </el-descriptions-item>
            <el-descriptions-item
              label="异常标签"
              :span="2"
            >
              <TrackingAbnormalityTags :labels="basis.record.labels" />
            </el-descriptions-item>
            <el-descriptions-item
              v-if="!target.editable || blockedReason"
              label="当前报废实物码"
              :span="2"
            >
              <div class="code-list">
                {{ originalMarks.map(trackingScrappedMarkCode).join('、') || '—' }}
              </div>
            </el-descriptions-item>
          </template>
        </el-descriptions>
        <el-skeleton
          v-if="loading && !basis"
          :rows="3"
          animated
        />
        <el-alert
          v-if="readError"
          :title="readError"
          type="error"
          :closable="false"
          show-icon
        />
        <TrackingSubmissionNotice
          :message="failure"
          :unconfirmed="unconfirmed"
          :retryable="retryable && canOperate"
          :conflict="conflict"
          :busy="submitting || loading"
          allow-discard
          can-refresh
          @retry="retry"
          @discard="discard"
          @refresh="refresh"
        />
        <el-alert
          v-if="stale && !conflict"
          title="追踪卡或报废登记已更新。当前输入已保留，请载入最新资料后核对。"
          type="warning"
          :closable="false"
          show-icon
        />
        <el-alert
          v-if="blockedReason && !unconfirmed"
          :title="blockedReason"
          type="warning"
          :closable="false"
          show-icon
        />

        <el-form
          v-if="target.editable && basis && !blockedReason"
          label-position="top"
          :disabled="locked"
        >
          <el-form-item
            v-if="!basis.record.quantityBlockedReason || hasMarks"
            label="本次更正组长"
            required
          >
            <span v-if="fixedPersonnelId">{{ fixedPersonnelLabel || fixedPersonnelId }}</span>
            <TrackingCandidatePicker
              v-else
              v-model="personnelId"
              kind="personnel"
              category="leader"
              :scope="scope"
              :disabled="locked"
              search-placeholder="请选择组长"
            />
          </el-form-item>
          <el-form-item
            v-if="!basis.record.quantityBlockedReason"
            label="更正后报废量"
            :error="quantityError"
            required
          >
            <div class="quantity-edit">
              <ProductionQuantityInput
                v-model="quantityText"
                :minimum="0"
                aria-label="更正后报废量"
                :disabled="locked"
              />
              <span v-if="remaining !== null && !quantityError"
                >更正后剩余
                <strong>{{ trackingQuantity(remaining, basis.card.unit) }}</strong></span
              >
              <el-button
                v-if="basis.record.quantity"
                type="danger"
                link
                :disabled="locked"
                @click="cancelScrap"
                >撤销本次报废</el-button
              >
            </div>
            <el-text
              v-if="quantityText === '0' && basis.record.quantity && !quantityError"
              type="warning"
              >{{
                selectedMarks.size
                  ? '请取消所有已选实物码，再确认撤销报废。'
                  : '确认后恢复本次报废的数量，保留原登记和变更记录。'
              }}</el-text
            >
            <el-text
              v-else-if="remaining === 0 && basis.card.quantity && !quantityError"
              type="warning"
              >确认后整盘报废，剩余盘量将变为 0。</el-text
            >
          </el-form-item>
          <el-alert
            v-else
            :title="basis.record.quantityBlockedReason"
            type="info"
            :closable="false"
          />
          <div
            v-if="
              !basis.record.quantityBlockedReason &&
              remaining !== null &&
              remaining !== basis.card.quantity &&
              !quantityError
            "
            class="quantity-effect"
          >
            <template v-if="reportPreview">
              <div v-if="reportPreview.unavailable">{{ reportPreview.unavailable }}</div>
              <template v-else>
                <el-checkbox v-model="correctReport">同时更正本工序报工记录</el-checkbox>
                <div v-if="reportPreview.needsReview">
                  <el-text type="warning"
                    >请核对报工记录。勾选后将按本站确认报工前登记的报废量合计重算。</el-text
                  >
                </div>
                <div class="report-preview">
                  <span>
                    报工记录中的报废量
                    {{ trackingQuantity(reportPreview.report.scrapQuantity) }}
                    <strong v-if="correctReport">
                      → {{ trackingQuantity(reportPreview.scrapQuantity, basis.card.unit) }}
                    </strong>
                  </span>
                  <span>
                    报工量 {{ trackingQuantity(reportPreview.report.reportedQuantity) }}
                    <strong v-if="correctReport">
                      → {{ trackingQuantity(reportPreview.reportedQuantity, basis.card.unit) }}
                    </strong>
                  </span>
                  <span v-if="!correctReport">本次不改报工记录</span>
                </div>
              </template>
            </template>
            <template
              v-else-if="
                basis.record.workReportId &&
                basis.card.visits.some(
                  (v) => v.id === basis?.record.visitId && v.completionKind === 'scrapped',
                ) &&
                remaining > 0
              "
              >更正后本站回到待报工，原来的零报工不再计入汇总。请回工作台重新确认报工。</template
            >
            <template v-else-if="basis.record.workReportId"
              >本次更正会调整「{{ basis.record.taskStepName }}」的报废量和预计报工量。</template
            >
            <template v-else>这笔报废在工序作业以外登记，已确认的报工量保持不变。</template>
            <div v-if="hasPendingNextStep">下一道工序尚未报工，投入量按更正后的盘量重新计算。</div>
          </div>
          <el-form-item
            v-if="hasMarks"
            label="更正后报废实物码"
          >
            <div class="mark-choice">
              <div
                class="selection-summary"
                role="status"
              >
                <strong>已选 {{ selectedMarks.size }} 件</strong>
                <span>{{ markCountHint }}</span>
              </div>
              <div
                v-if="originalMarks.length"
                class="selection-group"
              >
                <div class="selection-heading">
                  <strong>当前报废实物码</strong>
                  <span>取消勾选后恢复正常绑定。</span>
                </div>
                <div class="code-list code-controls">
                  <el-checkbox
                    v-for="mark in originalMarks"
                    :key="mark.itemMarkId"
                    :model-value="selectedMarks.has(mark.itemMarkId)"
                    @change="(value: unknown) => chooseMark(mark, Boolean(value))"
                    >{{ trackingScrappedMarkCode(mark) }}</el-checkbox
                  >
                </div>
              </div>
              <div
                v-if="addedMarks.length"
                class="selection-group"
              >
                <strong>新选实物码</strong>
                <div class="code-list code-controls">
                  <el-tag
                    v-for="mark in addedMarks"
                    :key="mark.itemMarkId"
                    :closable="!locked"
                    @close="chooseMark(mark, false)"
                    >{{ mark.markCode }}</el-tag
                  >
                </div>
              </div>
              <div class="mark-search">
                <el-input
                  v-model="markKeyword"
                  clearable
                  placeholder="搜索本卡正常绑定码"
                  aria-label="搜索本卡正常绑定码"
                  @keyup.enter.prevent="searchMarks"
                  @clear="searchMarks"
                />
                <el-button @click="searchMarks">查询</el-button>
              </div>
              <div
                v-if="marks.failed.value"
                class="selection-heading"
                role="alert"
              >
                <el-text type="danger">正常绑定码未加载。</el-text>
                <el-button
                  type="primary"
                  link
                  @click="marks.refresh"
                  >重试</el-button
                >
              </div>
              <el-table
                v-loading="marks.loading.value"
                :data="marks.rows.value"
                :empty-text="marks.failed.value ? '加载失败' : '没有符合条件的正常绑定码'"
                row-key="id"
                size="small"
                border
              >
                <el-table-column
                  label="选中"
                  width="68"
                >
                  <template #default="{ row }">
                    <el-checkbox
                      :aria-label="`报废实物码 ${row.markCode}`"
                      :model-value="selectedMarks.has(row.id)"
                      @change="
                        (value: unknown) =>
                          chooseMark({ itemMarkId: row.id, markCode: row.markCode }, Boolean(value))
                      "
                    />
                  </template>
                </el-table-column>
                <el-table-column
                  prop="markCode"
                  label="正常绑定码"
                  min-width="190"
                />
              </el-table>
              <PaginationFooter
                v-if="marks.total.value !== undefined"
                :total="marks.total.value"
                :current-page="marks.page.value"
                :page-size="marks.pageSize.value"
                :disabled="locked || marks.loading.value"
                :show-page-size="false"
                layout="prev, pager, next"
                compact
                @page-change="marks.changePage"
              />
              <el-text
                v-if="selectionError"
                type="danger"
                role="status"
              >
                当前选择不符合数量要求。
              </el-text>
            </div>
          </el-form-item>
          <el-form-item
            v-if="!basis.record.quantityBlockedReason || hasMarks"
            label="更正原因"
            required
          >
            <el-input
              v-model="reason"
              type="textarea"
              show-word-limit
              :rows="3"
              v-bind="textLimit(workOrderMaxLength.reason)"
            />
          </el-form-item>
        </el-form>
      </div>
      <template #aside>
        <ChangeHistoryTimeline
          :state="history.state.value"
          @load-earlier="history.loadEarlier"
          @retry="history.retry"
        />
      </template>
    </DetailAsideLayout>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="requestClose"
      >
        {{ target.editable ? '取消' : '关闭' }}
      </el-button>
      <el-button
        :loading="loading"
        :disabled="submitting"
        @click="refresh"
      >
        {{ unconfirmed ? '刷新变更记录' : stale || conflict ? '载入最新资料' : '刷新资料' }}
      </el-button>
      <el-button
        v-if="
          target.editable && !blockedReason && (!basis?.record.quantityBlockedReason || hasMarks)
        "
        :disabled="!canSubmit"
        :loading="submitting"
        type="primary"
        @click="submit"
      >
        确认更正
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { workOrderMaxLength } from '@mes/contracts/production';
import { computed } from 'vue';
import { listProductionTrackingScrapHistory } from '../../../api/generated/production-tracking';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useProductionHistoryQuery } from '../history/use-production-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import TrackingAbnormalityTags from './TrackingAbnormalityTags.vue';
import TrackingCandidatePicker from './TrackingCandidatePicker.vue';
import TrackingSubmissionNotice from './TrackingSubmissionNotice.vue';
import {
  trackingPersonnelLabel,
  trackingQuantity,
  trackingScrappedMarkCode,
  trackingTime,
} from './tracking-presentation';
import { describeTrackingScrapChange } from './tracking-scrap-history';
import {
  useTrackingScrapCorrection,
  type TrackingScrapTarget,
} from './use-tracking-scrap-correction';

const props = defineProps<{
  target: TrackingScrapTarget;
  canOperate: boolean;
  visible: boolean;
  scope: WorkOrderPageScope;
  routeName: 'production-tracking' | 'production-workbench';
  fixedPersonnelId?: string | null;
  fixedPersonnelLabel?: string;
}>();
const emit = defineEmits<{ close: [] }>();
const {
  basis,
  quantityText,
  quantityError,
  correctReport,
  reportPreview,
  remaining,
  hasPendingNextStep,
  hasMarks,
  cancelScrap,
  blockedReason,
  loading,
  readError,
  stale,
  locked,
  personnelId,
  reason,
  originalMarks,
  selectedMarks,
  addedMarks,
  markCountHint,
  selectionError,
  marks,
  markKeyword,
  mutation: { submitting, failure, unconfirmed, retryable, conflict },
  canSubmit,
  chooseMark,
  searchMarks,
  reloadBasis,
  requestClose,
  discardSubmission,
  submit,
  retry,
} = useTrackingScrapCorrection(props, () => emit('close'));
const history = useProductionHistoryQuery(
  computed(() => props.target.abnormalityId),
  { isCurrent: props.scope.isCurrent, isActive: () => props.visible && props.scope.isActive() },
  (id, pagination, { signal }) =>
    listProductionTrackingScrapHistory(props.target.cardId, id, pagination, {
      signal,
      skipErrorHandling: true,
    }),
  describeTrackingScrapChange,
);

function refresh(): void {
  history.refresh();
  void reloadBasis();
}
async function discard(): Promise<void> {
  await discardSubmission();
  history.refresh();
}
</script>

<style scoped>
.quantity-effect {
  margin: 0 0 14px;
  color: var(--el-text-color-regular);
}
.quantity-edit,
.report-preview {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.scrap-detail {
  display: grid;
  gap: 16px;
  overflow-wrap: anywhere;
}
.mark-choice,
.selection-group {
  display: grid;
  gap: 8px;
  min-width: 0;
  width: 100%;
}
.selection-summary,
.selection-heading,
.code-controls,
.mark-search {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.selection-heading span,
.selection-summary span {
  color: var(--el-text-color-regular);
}
.code-list {
  max-height: 8rem;
  overflow: auto;
  overflow-wrap: anywhere;
}
.code-controls .el-checkbox {
  max-width: 100%;
  min-height: 24px;
  height: auto;
  margin-inline-end: 0;
  white-space: normal;
}
.code-controls :deep(.el-checkbox__label) {
  overflow-wrap: anywhere;
}
.mark-search .el-input {
  flex: 1 1 160px;
}
</style>
