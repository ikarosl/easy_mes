import { incomingInspectionPermissions } from '@mes/contracts/procurement';
import { ElMessage } from 'element-plus';
import {
  computed,
  onActivated,
  onScopeDispose,
  ref,
  shallowReactive,
  shallowRef,
  watch,
} from 'vue';
import type {
  DocumentResultDto,
  InspectionReceiptLineDto,
  InspectionReportDto,
  InspectionReportPageDto,
} from '../../api/generated/api.schemas';
import {
  getIncomingInspectionReport,
  getInspectionReceiptLine,
  listIncomingInspectionReports,
  saveIncomingInspectionReport,
} from '../../api/generated/incoming-inspections';
import { ApiRequestError } from '../../api/http';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import { RouteMessageBox } from '../../utils/route-message-box';
import {
  incomingInspectionPayload,
  initialIncomingInspectionDraft,
  type IncomingInspectionDraft,
} from './incoming-inspection-form';
import { inspectionReadError, requireInspectionResponse } from './inspection-requests';

export interface InspectionLocation {
  receiptLineId?: string;
  reportId?: string;
  tab?: 'history';
  fromRoute?: boolean;
}

export function useIncomingInspectionDetail(
  onChanged: (receiptId: string, firstReport: boolean) => void,
  onLocated: (source: InspectionReceiptLineDto) => void,
) {
  const auth = useAuthStore();
  const selection = shallowRef<InspectionLocation>();
  const line = shallowRef<InspectionReceiptLineDto>();
  const history = shallowRef<InspectionReportPageDto>();
  const reports = shallowReactive(new Map<string, InspectionReportDto>());
  const historyReportId = ref('');
  const tab = ref('current');
  const draft = ref<IncomingInspectionDraft>();
  const attempted = ref(false);
  const validationError = ref('');
  const sourceLoading = ref(false);
  const historyLoading = ref(false);
  const reportLoading = ref(false);
  const sourceError = ref('');
  const historyError = ref('');
  const reportError = ref('');
  const sourceRequest = useLatestReadRequest(() => (sourceLoading.value = false));
  const historyRequest = useLatestReadRequest(() => (historyLoading.value = false));
  const reportRequest = useLatestReadRequest(() => (reportLoading.value = false));
  let baseline = '';
  let confirming = false;
  let disposed = false;
  const sessionGeneration = auth.sessionGeneration;
  const command = useIdempotentSubmission<DocumentResultDto>(
    {
      isCurrent: () => !disposed && auth.sessionGeneration === sessionGeneration,
      isActive: sourceRequest.isActive,
    },
    (data) => typeof data.id === 'string' && Boolean(data.id),
    'transport',
  );
  const { submitting, conflict, unconfirmed: uncertain, retryable } = command;
  const failure = computed(() => validationError.value || command.failure.value);

  const canInspect = computed(() => auth.hasPermission(incomingInspectionPermissions.inspect));
  const currentReportId = computed(() =>
    history.value ? history.value.currentReportId : (line.value?.currentReport?.id ?? null),
  );
  const currentReport = computed(() => reports.get(currentReportId.value ?? ''));
  const selectedReport = computed(() => reports.get(historyReportId.value));
  const visibleReportId = computed(() =>
    tab.value === 'current' ? currentReportId.value : historyReportId.value || null,
  );
  const predecessorChanged = computed(() =>
    Boolean(draft.value && draft.value.previousRecordId !== currentReportId.value),
  );
  const dirty = computed(() => Boolean(draft.value && JSON.stringify(draft.value) !== baseline));
  const closeStatus = computed(() =>
    submitting.value ? 'saving' : dirty.value || uncertain.value ? 'dirty' : 'clean',
  );

  function discardDraft(): void {
    draft.value = undefined;
    attempted.value = false;
    validationError.value = '';
    command.reset();
    baseline = '';
  }

  function reset(): void {
    sourceRequest.invalidate();
    historyRequest.invalidate();
    reportRequest.invalidate();
    selection.value = undefined;
    line.value = undefined;
    history.value = undefined;
    reports.clear();
    historyReportId.value = '';
    tab.value = 'current';
    sourceError.value = '';
    historyError.value = '';
    reportError.value = '';
    discardDraft();
  }

  async function confirmDiscard(): Promise<boolean> {
    if (confirming) return false;
    confirming = true;
    try {
      return await command.confirmDiscard(dirty.value);
    } finally {
      confirming = false;
    }
  }

  async function close(): Promise<boolean> {
    if (!(await confirmDiscard())) return false;
    reset();
    return true;
  }

  async function open(target: InspectionLocation): Promise<boolean> {
    if (!sourceRequest.isActive() || (!target.receiptLineId && !target.reportId)) return false;
    if (target.fromRoute && line.value && target.receiptLineId === line.value.receiptLineId) {
      selection.value = target;
      tab.value = target.reportId || target.tab === 'history' ? 'history' : 'current';
      historyReportId.value = target.reportId ?? '';
      await loadSource();
      return true;
    }
    if (selection.value && !(await close())) return false;
    if (!sourceRequest.isActive()) return false;
    selection.value = target;
    await loadSource();
    return true;
  }

  async function loadSource(): Promise<void> {
    const target = selection.value;
    if (!target || !sourceRequest.isActive()) return;
    const generation = auth.sessionGeneration;
    const { signal, isCurrent } = sourceRequest.begin(
      () => selection.value === target && auth.sessionGeneration === generation,
    );
    sourceLoading.value = true;
    sourceError.value = '';
    try {
      let id = target.receiptLineId ?? line.value?.receiptLineId;
      if (!id) {
        const reportId = target.reportId!;
        const { data } = await getIncomingInspectionReport(reportId, {
          signal,
          skipErrorHandling: true,
        });
        if (!isCurrent()) return;
        requireInspectionResponse(
          data?.id === reportId && data.receiptLineId && data.header && data.inspectionDetails,
          '报告详情未能加载，请重试。',
        );
        reports.set(reportId, data);
        id = data.receiptLineId;
      }
      const { data } = await getInspectionReceiptLine(id, { signal, skipErrorHandling: true });
      if (!isCurrent()) return;
      requireInspectionResponse(data?.receiptLineId === id, '到货明细未能加载，请重试。');
      const firstLoad = !line.value;
      line.value = data;
      if (target.fromRoute) onLocated(data);
      if (firstLoad) {
        if (target.reportId || target.tab === 'history') {
          tab.value = 'history';
          historyReportId.value = target.reportId ?? '';
        } else if (!data.currentReport && !data.isVoided && canInspect.value) {
          startDraft();
        } else if (!data.currentReport) {
          tab.value = 'history';
        }
      }
      void loadHistory(history.value?.page ?? 1, history.value?.pageSize ?? 10);
    } catch (cause) {
      if (isCurrent()) sourceError.value = inspectionReadError(cause, '到货明细未能加载，请重试。');
    } finally {
      if (isCurrent()) sourceLoading.value = false;
    }
  }

  async function loadHistory(page = 1, pageSize = history.value?.pageSize ?? 10): Promise<void> {
    const receiptLineId = line.value?.receiptLineId;
    if (!receiptLineId || !historyRequest.isActive()) return;
    const generation = auth.sessionGeneration;
    const { signal, isCurrent } = historyRequest.begin(
      () => line.value?.receiptLineId === receiptLineId && auth.sessionGeneration === generation,
    );
    historyLoading.value = true;
    historyError.value = '';
    try {
      const { data } = await listIncomingInspectionReports(
        receiptLineId,
        { page, pageSize },
        { signal, skipErrorHandling: true },
      );
      if (!isCurrent()) return;
      requireInspectionResponse(Array.isArray(data?.items), '报告历史未能加载，请重试。');
      history.value = data;
    } catch (cause) {
      if (isCurrent())
        historyError.value = inspectionReadError(cause, '报告历史未能加载，请重试。');
    } finally {
      if (isCurrent()) historyLoading.value = false;
    }
  }

  async function loadReport(): Promise<void> {
    const id = visibleReportId.value;
    const receiptLineId = line.value?.receiptLineId;
    reportRequest.invalidate();
    reportError.value = '';
    if (!id || !receiptLineId || reports.has(id) || !reportRequest.isActive()) return;
    const generation = auth.sessionGeneration;
    const { signal, isCurrent } = reportRequest.begin(
      () =>
        visibleReportId.value === id &&
        line.value?.receiptLineId === receiptLineId &&
        auth.sessionGeneration === generation,
    );
    reportLoading.value = true;
    try {
      const { data } = await getIncomingInspectionReport(id, { signal, skipErrorHandling: true });
      if (!isCurrent()) return;
      requireInspectionResponse(
        data?.id === id && data.header && data.inspectionDetails,
        '报告详情未能加载，请重试。',
      );
      if (data.receiptLineId !== receiptLineId) {
        throw new ApiRequestError('所选报告不属于这条到货明细。', { status: 400 });
      }
      reports.set(id, data);
    } catch (cause) {
      if (isCurrent()) reportError.value = inspectionReadError(cause, '报告详情未能加载，请重试。');
    } finally {
      if (isCurrent()) reportLoading.value = false;
    }
  }

  function showReport(id: string): void {
    tab.value = 'history';
    historyReportId.value = id;
    if (reportError.value) void loadReport();
  }

  function startDraft(report?: InspectionReportDto): void {
    if (draft.value || !line.value || line.value.isVoided || !canInspect.value) return;
    if ((report?.id ?? null) !== currentReportId.value) return;
    draft.value = initialIncomingInspectionDraft(report);
    baseline = JSON.stringify(draft.value);
    tab.value = 'current';
  }

  async function cancelDraft(): Promise<void> {
    if (await confirmDiscard()) discardDraft();
  }

  async function rebaseDraft(): Promise<void> {
    const editing = draft.value;
    const latest = currentReport.value;
    if (!editing || !latest || !predecessorChanged.value || uncertain.value || confirming) return;
    confirming = true;
    try {
      await RouteMessageBox.confirm(
        `将以 ${latest.reportNo} 为原报告并保留已填的草稿。请核对检查记录和修订原因后保存。`,
        '接续当前报告',
        { type: 'warning', confirmButtonText: '接续当前报告' },
      );
      if (
        draft.value === editing &&
        currentReportId.value === latest.id &&
        sourceRequest.isActive()
      ) {
        editing.previousRecordId = latest.id;
        validationError.value = '';
        command.reset();
      }
    } catch {
      // 保留当前草稿供核对。
    } finally {
      confirming = false;
    }
  }

  async function save(retry = false): Promise<void> {
    const editing = draft.value;
    const source = line.value;
    if (!editing || !source || submitting.value || !canInspect.value) return;
    if (
      !retry &&
      (uncertain.value ||
        source.isVoided ||
        predecessorChanged.value ||
        sourceLoading.value ||
        historyLoading.value ||
        sourceError.value ||
        historyError.value ||
        conflict.value)
    )
      return;
    let result: DocumentResultDto | undefined;
    if (retry) {
      result = await command.retry();
    } else {
      attempted.value = true;
      validationError.value = '';
      let payload: ReturnType<typeof incomingInspectionPayload>;
      try {
        payload = incomingInspectionPayload(editing);
      } catch (error) {
        validationError.value = error instanceof Error ? error.message : '请核对报告内容。';
        return;
      }
      result = await command.submit((options) =>
        saveIncomingInspectionReport(source.receiptLineId, payload, options),
      );
    }
    if (disposed || auth.sessionGeneration !== sessionGeneration) return;
    if (!result) {
      if (command.failure.value && !uncertain.value) void loadSource();
      return;
    }
    discardDraft();
    history.value = undefined;
    showReport(result.id);
    if (sourceRequest.isActive())
      ElMessage.success(editing.previousRecordId ? '报告已修订' : '报告已登记');
    onChanged(source.receiptId, !editing.previousRecordId);
    void loadSource();
  }

  watch([visibleReportId, () => line.value?.receiptLineId], loadReport);
  onActivated(() => {
    if (selection.value && (!line.value || !history.value)) void loadSource();
    if (visibleReportId.value && !reports.has(visibleReportId.value)) void loadReport();
  });
  onScopeDispose(() => (disposed = true));

  return {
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
  };
}
