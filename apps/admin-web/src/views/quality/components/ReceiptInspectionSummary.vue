<template>
  <section
    v-if="canView"
    v-loading="loading"
    class="inspection-summary"
    aria-label="来料质检"
  >
    <header class="summary-header">
      <h4>来料质检</h4>
      <div class="summary-actions">
        <el-button
          type="primary"
          link
          @click="goToQuality()"
          >在质检列表查看</el-button
        >
        <el-button
          type="primary"
          link
          @click="goToQuality('history')"
          >报告历史</el-button
        >
      </div>
    </header>
    <div
      v-if="error"
      class="summary-error"
    >
      <InlineHint tone="danger">{{ error }}</InlineHint>
      <el-button
        type="primary"
        link
        @click="load"
        >重试质检摘要</el-button
      >
    </div>
    <el-descriptions
      v-else-if="summary"
      border
      :column="2"
      size="small"
    >
      <el-descriptions-item
        label="当前报告"
        :span="2"
      >
        <div
          v-if="currentReport"
          class="report-summary"
        >
          <el-button
            type="primary"
            link
            @click="goToQuality('report', currentReport.id)"
          >
            {{ currentReport.reportNo }}
          </el-button>
          <span>{{ incomingInspectionMethodLabels[currentReport.inspectionMethod] }}</span>
          <span>检验于 {{ formatBeijingDateTime(currentReport.inspectedAt) }}</span>
        </div>
        <span v-else>尚未填写报告</span>
      </el-descriptions-item>
      <el-descriptions-item
        v-if="currentReport"
        label="合格 / 不合格"
        :span="2"
      >
        {{ currentReport.qualifiedQuantity }} / {{ currentReport.unqualifiedQuantity }}
        {{ line.unit }}
      </el-descriptions-item>
      <el-descriptions-item label="报告记录">{{ summary.reportCount }} 条</el-descriptions-item>
      <el-descriptions-item label="历史版本">{{ historyCount }} 条</el-descriptions-item>
    </el-descriptions>
    <p
      v-else
      class="summary-loading"
    >
      正在读取质检摘要…
    </p>
  </section>
</template>

<script setup lang="ts">
import {
  incomingInspectionMethodLabels,
  incomingInspectionPermissions,
} from '@mes/contracts/procurement';
import { formatBeijingDateTime } from '@mes/utils';
import { computed, onActivated, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { InspectionReceiptLineDto, ReceiptLineDto } from '../../../api/generated/api.schemas';
import { getInspectionReceiptLine } from '../../../api/generated/incoming-inspections';
import InlineHint from '../../../components/InlineHint.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import {
  incomingInspectionRoute,
  inspectionReadError,
  requireInspectionResponse,
} from '../inspection-requests';

const props = defineProps<{
  line: Pick<ReceiptLineDto, 'id' | 'receiptId' | 'unit'>;
  receiptNo: string;
}>();
const auth = useAuthStore();
const router = useRouter();
const canView = computed(() => auth.hasPermission(incomingInspectionPermissions.view));
const summary = shallowRef<InspectionReceiptLineDto>();
const loading = ref(false);
const error = ref('');
const currentReport = computed(() => summary.value?.currentReport);
const historyCount = computed(
  () => (summary.value?.reportCount ?? 0) - Number(Boolean(currentReport.value)),
);
const read = useLatestReadRequest(() => (loading.value = false));

async function load(): Promise<void> {
  if (!canView.value || !read.isActive()) return;
  const generation = auth.sessionGeneration;
  const { line } = props;
  const { signal, isCurrent } = read.begin(
    () => canView.value && auth.sessionGeneration === generation && props.line === line,
  );
  loading.value = true;
  error.value = '';
  try {
    const { data } = await getInspectionReceiptLine(line.id, { signal, skipErrorHandling: true });
    if (!isCurrent()) return;
    requireInspectionResponse(
      data?.receiptLineId === line.id &&
        data.receiptId === line.receiptId &&
        Number.isSafeInteger(data.reportCount) &&
        data.reportCount >= 0 &&
        Boolean(data.reportCount) === Boolean(data.currentReport) &&
        (!data.currentReport || data.currentReport.receiptLineId === line.id),
      '质检摘要未能读取，请重试。',
    );
    summary.value = data;
  } catch (cause) {
    if (isCurrent()) error.value = inspectionReadError(cause, '质检摘要未能读取，请重试。');
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

function goToQuality(target?: 'history' | 'report', reportId?: string): void {
  if (!canView.value) return;
  void router.push({
    name: incomingInspectionRoute,
    query: !target
      ? { receiptNo: props.receiptNo, focusLineId: props.line.id }
      : {
          receiptLineId: props.line.id,
          ...(target === 'history' ? { tab: 'history' } : {}),
          ...(target === 'report' && reportId ? { reportId } : {}),
        },
  });
}

watch(
  [() => props.line, canView],
  () => {
    read.invalidate();
    summary.value = undefined;
    error.value = '';
    void load();
  },
  { immediate: true },
);
onActivated(() => {
  if (!loading.value) void load();
});
</script>

<style scoped>
.inspection-summary {
  margin-bottom: 12px;
}
.summary-header,
.summary-actions,
.report-summary,
.summary-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
}
.summary-header {
  justify-content: space-between;
  margin-bottom: 6px;
}
.summary-header h4,
.summary-loading {
  margin: 0;
}
.summary-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.summary-loading {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
