import {
  onActivated,
  onDeactivated,
  onScopeDispose,
  reactive,
  ref,
  shallowReactive,
  shallowRef,
} from 'vue';
import type {
  InspectionReceiptLineDto,
  InspectionReceiptsPageDto,
} from '../../api/generated/api.schemas';
import {
  listInspectionReceiptLines,
  listInspectionReceipts,
} from '../../api/generated/incoming-inspections';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import { inspectionReadError, requireInspectionResponse } from './inspection-requests';

export interface InspectionReceiptLinesState {
  items?: InspectionReceiptLineDto[];
  loading: boolean;
  error?: string;
}

export function useIncomingInspectionReceipts() {
  const auth = useAuthStore();
  const keyword = ref('');
  const voided = ref<boolean>();
  const page = ref(1);
  const pageSize = ref(10);
  const result = shallowRef<InspectionReceiptsPageDto>();
  const states = shallowReactive(new Map<string, InspectionReceiptLinesState>());
  const expanded = reactive(new Set<string>());
  const loading = ref(false);
  const error = ref('');
  const sourceRequest = useLatestReadRequest(() => (loading.value = false));
  const lineRequests = new Map<string, AbortController>();
  const changedWhileInactive = new Set<string>();
  const locatedLine = shallowRef<Pick<InspectionReceiptLineDto, 'receiptNo' | 'receiptLineId'>>();
  let loaded = false;

  function abortLines(id: string): void {
    const request = lineRequests.get(id);
    if (!request) return;
    lineRequests.delete(id);
    request.abort();
    const state = states.get(id);
    if (state) states.set(id, { ...state, loading: false });
  }

  function stopLineRequests(): void {
    for (const id of lineRequests.keys()) abortLines(id);
  }

  async function loadLines(id: string): Promise<void> {
    if (!sourceRequest.isActive()) return;
    abortLines(id);
    const controller = new AbortController();
    const generation = auth.sessionGeneration;
    lineRequests.set(id, controller);
    states.set(id, { items: states.get(id)?.items, loading: true });
    const isCurrent = () =>
      sourceRequest.isActive() &&
      lineRequests.get(id) === controller &&
      auth.sessionGeneration === generation;
    try {
      const { data } = await listInspectionReceiptLines(id, {
        signal: controller.signal,
        skipErrorHandling: true,
      });
      if (!isCurrent()) return;
      requireInspectionResponse(
        Array.isArray(data) && data.every((line) => line.receiptId === id),
        '到货物料未能加载，请重试。',
      );
      states.set(id, { items: data, loading: false });
    } catch (cause) {
      if (isCurrent()) {
        states.set(id, {
          items: states.get(id)?.items,
          error: inspectionReadError(cause, '到货物料未能加载，请重试。'),
          loading: false,
        });
      }
    } finally {
      if (isCurrent()) lineRequests.delete(id);
    }
  }

  async function load(): Promise<void> {
    if (!sourceRequest.isActive()) return;
    loaded = false;
    const generation = auth.sessionGeneration;
    const { signal, isCurrent } = sourceRequest.begin(() => auth.sessionGeneration === generation);
    loading.value = true;
    error.value = '';
    try {
      const { data } = await listInspectionReceipts(
        {
          receiptNo: locatedLine.value?.receiptNo,
          keyword: locatedLine.value ? undefined : keyword.value.trim() || undefined,
          voided: voided.value,
          page: page.value,
          pageSize: pageSize.value,
        },
        { signal, skipErrorHandling: true },
      );
      if (!isCurrent()) return;
      requireInspectionResponse(Array.isArray(data?.items), '到货目录未能加载，请重试。');
      result.value = data;
      const target = data.items.find(
        (receipt) => receipt.receiptNo === locatedLine.value?.receiptNo,
      );
      if (target) expanded.add(target.receiptId);
      const displayed = new Set(data.items.map((receipt) => receipt.receiptId));
      for (const id of states.keys()) {
        if (displayed.has(id)) continue;
        abortLines(id);
        states.delete(id);
        expanded.delete(id);
      }
      for (const id of expanded) {
        if (displayed.has(id)) void loadLines(id);
      }
    } catch (cause) {
      if (isCurrent()) error.value = inspectionReadError(cause, '到货目录未能加载，请重试。');
    } finally {
      if (isCurrent()) {
        loading.value = false;
        loaded = true;
      }
    }
  }

  function expand(id: string): void {
    expanded.add(id);
    const state = states.get(id);
    if (!state?.loading && !state?.items) void loadLines(id);
  }

  function toggle(id: string): void {
    if (expanded.delete(id)) abortLines(id);
    else expand(id);
  }

  function expandPage(): void {
    for (const item of result.value?.items ?? []) expand(item.receiptId);
  }

  function collapsePage(): void {
    for (const item of result.value?.items ?? []) {
      expanded.delete(item.receiptId);
      abortLines(item.receiptId);
    }
  }

  function locate(line: Pick<InspectionReceiptLineDto, 'receiptNo' | 'receiptLineId'>): void {
    const sameReceipt = locatedLine.value?.receiptNo === line.receiptNo;
    locatedLine.value = line;
    keyword.value = line.receiptNo;
    const current = result.value?.items.find((item) => item.receiptNo === line.receiptNo);
    if (sameReceipt && current && voided.value === undefined) {
      expand(current.receiptId);
      return;
    }
    voided.value = undefined;
    page.value = 1;
    result.value = undefined;
    void load();
  }

  function clearLocation(): void {
    locatedLine.value = undefined;
  }

  function refreshChangedReceipt(id: string, firstReport: boolean): void {
    const list = result.value;
    if (firstReport && list) {
      result.value = {
        ...list,
        items: list.items.map((item) =>
          item.receiptId === id && item.pendingReportCount !== null
            ? { ...item, pendingReportCount: Math.max(0, item.pendingReportCount - 1) }
            : item,
        ),
      };
    }
    if (!sourceRequest.isActive()) changedWhileInactive.add(id);
    else if (expanded.has(id)) void loadLines(id);
    else states.delete(id);
  }

  onActivated(() => {
    if (!loaded && !loading.value) void load();
    for (const id of expanded) {
      if (!states.get(id)?.items || changedWhileInactive.has(id)) void loadLines(id);
    }
    changedWhileInactive.clear();
  });
  onDeactivated(stopLineRequests);
  onScopeDispose(stopLineRequests);

  return {
    keyword,
    voided,
    page,
    pageSize,
    result,
    states,
    expanded,
    loading,
    error,
    locatedLine,
    load,
    loadLines,
    toggle,
    expandPage,
    collapsePage,
    locate,
    clearLocation,
    refreshChangedReceipt,
  };
}
