<template>
  <RouteDialog
    :model-value="Boolean(selection)"
    :title="incomingInspectionReportTitle"
    width="min(1140px, calc(100% - 32px))"
    :before-close="beforeClose"
    :show-close="!submitting"
    :close-on-press-escape="!submitting"
  >
    <div
      v-loading="sourceLoading"
      class="inspection-detail"
    >
      <div
        v-if="sourceError"
        class="request-notice"
      >
        <InlineHint tone="danger">{{ sourceError }}</InlineHint>
        <el-button
          link
          type="primary"
          @click="loadSource"
          >重试到货详情</el-button
        >
      </div>
      <template v-if="line">
        <InlineHint
          v-if="line.isVoided"
          tone="warning"
        >
          到货单 {{ line.receiptNo }} 已作废，原报告仍可查看和打印。
          <span v-if="line.voidReason">作废原因：{{ line.voidReason }}</span>
        </InlineHint>
        <el-descriptions
          border
          :column="3"
          size="small"
        >
          <el-descriptions-item label="物料名称">{{ line.materialName }}</el-descriptions-item>
          <el-descriptions-item label="物料编码">{{ line.materialCode }}</el-descriptions-item>
          <el-descriptions-item label="供应商">{{ line.supplierName }}</el-descriptions-item>
          <el-descriptions-item label="采购单号">{{ line.purchaseNo }}</el-descriptions-item>
          <el-descriptions-item label="到货单号">{{ line.receiptNo }}</el-descriptions-item>
          <el-descriptions-item label="本次到货"
            >{{ line.receivedQuantity }} {{ line.unit }}</el-descriptions-item
          >
        </el-descriptions>
        <div
          v-if="historyError"
          class="request-notice"
        >
          <InlineHint tone="danger">{{ historyError }}</InlineHint>
          <el-button
            link
            type="primary"
            @click="loadHistory(history?.page)"
            >重试报告历史</el-button
          >
        </div>
        <div
          v-if="failure"
          class="request-notice"
        >
          <InlineHint :tone="uncertain || conflict ? 'warning' : 'danger'">
            {{ failure }}
          </InlineHint>
          <el-button
            v-if="uncertain"
            link
            type="primary"
            @click="reviewHistory"
          >
            刷新报告历史
          </el-button>
        </div>
        <el-tabs v-model="tab">
          <el-tab-pane
            :label="draft ? (draft.previousRecordId ? '修订报告' : '填写报告') : '当前报告'"
            name="current"
          >
            <template v-if="draft">
              <InlineHint
                v-if="predecessorChanged"
                tone="warning"
                class="draft-notice"
              >
                当前报告已更新。可到报告历史查看最新内容，原草稿已保留。
                <el-button
                  v-if="currentReport && !line.isVoided && canInspect && !uncertain"
                  type="primary"
                  link
                  @click="rebaseDraft"
                >
                  以 {{ currentReport.reportNo }} 为原报告接续修订
                </el-button>
              </InlineHint>
              <InlineHint
                v-else-if="draft.previousRecordId"
                class="draft-notice"
              >
                原报告
                {{ currentReport?.reportNo ?? line.currentReport?.reportNo }}
                将保留。保存时请填写修订原因。
              </InlineHint>
              <div
                v-if="predecessorChanged && reportError"
                class="request-notice"
              >
                <InlineHint tone="danger">{{ reportError }}</InlineHint>
                <el-button
                  link
                  type="primary"
                  @click="loadReport"
                  >重试读取当前报告</el-button
                >
              </div>
              <InspectionReportForm
                v-model="draft"
                :unit="line.unit"
                :disabled="submitting || uncertain || line.isVoided || !canInspect"
                :attempted="attempted"
              />
            </template>
            <template v-else>
              <div
                v-if="reportError && tab === 'current'"
                class="request-notice"
              >
                <InlineHint tone="danger">{{ reportError }}</InlineHint>
                <el-button
                  link
                  type="primary"
                  @click="loadReport"
                  >重试报告详情</el-button
                >
              </div>
              <div
                v-else-if="currentReportId"
                v-loading="reportLoading"
                class="report-content"
              >
                <InspectionReportView
                  v-if="currentReport"
                  :key="currentReport.id"
                  :report="currentReport"
                  :current-report-id="currentReportId"
                  @open-previous="showReport"
                />
              </div>
              <el-empty
                v-else
                description="尚未填写报告"
                :image-size="56"
              />
            </template>
          </el-tab-pane>
          <el-tab-pane
            label="报告历史"
            name="history"
          >
            <InspectionReportHistory
              :history="history"
              :loading="historyLoading"
              :unit="line.unit"
              @open-report="showReport"
              @change-page="loadHistory"
              @change-page-size="loadHistory(1, $event)"
            />
            <div
              v-if="reportError && tab === 'history'"
              class="request-notice"
            >
              <InlineHint tone="danger">{{ reportError }}</InlineHint>
              <el-button
                link
                type="primary"
                @click="loadReport"
                >重试报告详情</el-button
              >
            </div>
            <div
              v-else-if="selectedReport || (tab === 'history' && reportLoading)"
              v-loading="reportLoading"
              class="report-content"
            >
              <InspectionReportView
                v-if="selectedReport"
                :key="selectedReport.id"
                :report="selectedReport"
                :current-report-id="currentReportId"
                @open-previous="showReport"
              />
            </div>
          </el-tab-pane>
        </el-tabs>
      </template>
    </div>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="closeDialog"
        >关闭</el-button
      >
      <template v-if="draft">
        <el-button
          v-if="tab === 'current'"
          :disabled="submitting"
          @click="cancelDraft"
          >取消编辑</el-button
        >
        <el-button
          v-if="retryable"
          type="primary"
          :disabled="!canInspect"
          :loading="submitting"
          @click="save(true)"
        >
          重试原请求
        </el-button>
        <el-button
          v-else-if="tab === 'current'"
          type="primary"
          :disabled="saveDisabled"
          :loading="submitting"
          @click="save()"
        >
          {{ draft.previousRecordId ? '保存修订报告' : '保存报告' }}
        </el-button>
      </template>
      <el-button
        v-else-if="tab === 'current' && line && !line.isVoided && canInspect"
        type="primary"
        :disabled="
          sourceLoading ||
          historyLoading ||
          Boolean(sourceError || historyError) ||
          Boolean(currentReportId && !currentReport)
        "
        @click="startDraft(currentReport)"
      >
        {{ currentReportId ? '修订报告' : '填写报告' }}
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { InspectionReceiptLineDto } from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { incomingInspectionReportTitle } from '../incoming-inspection-form';
import { useIncomingInspectionDetail } from '../use-incoming-inspection-detail';
import InspectionReportForm from './InspectionReportForm.vue';
import InspectionReportHistory from './InspectionReportHistory.vue';
import InspectionReportView from './InspectionReportView.vue';

const emit = defineEmits<{
  closed: [];
  changed: [receiptId: string, firstReport: boolean];
  located: [line: InspectionReceiptLineDto];
}>();
const {
  selection,
  line,
  draft,
  tab,
  attempted,
  submitting,
  failure,
  canInspect,
  currentReportId,
  currentReport,
  selectedReport,
  predecessorChanged,
  uncertain,
  conflict,
  retryable,
  closeStatus,
  history,
  sourceLoading,
  historyLoading,
  reportLoading,
  sourceError,
  historyError,
  reportError,
  open,
  close,
  loadSource,
  loadHistory,
  loadReport,
  showReport,
  startDraft,
  cancelDraft,
  rebaseDraft,
  save,
} = useIncomingInspectionDetail(
  (id, firstReport) => emit('changed', id, firstReport),
  (source) => emit('located', source),
);

const saveDisabled = computed(
  () =>
    !canInspect.value ||
    !line.value ||
    line.value.isVoided ||
    sourceLoading.value ||
    historyLoading.value ||
    Boolean(sourceError.value || historyError.value) ||
    predecessorChanged.value ||
    uncertain.value ||
    conflict.value,
);

function beforeClose(done: () => void): void {
  void closeDialog().then((closed) => {
    if (closed) done();
  });
}

async function closeDialog(): Promise<boolean> {
  if (!(await close())) return false;
  emit('closed');
  return true;
}

function reviewHistory(): void {
  tab.value = 'history';
  void loadHistory();
}

defineExpose({ open, close, closeStatus, visible: computed(() => Boolean(selection.value)) });
</script>

<style scoped>
.inspection-detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-height: 72px;
}
.request-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.draft-notice {
  margin-bottom: 14px;
}
.report-content {
  min-height: 70px;
}
.inspection-detail :deep(.el-descriptions__content) {
  overflow-wrap: anywhere;
}
</style>
