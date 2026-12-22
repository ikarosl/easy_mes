import { trackingReportCorrectionHours } from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { onActivated, onDeactivated, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type {
  getProductionTrackingCard,
  getProductionTrackingWorkbench,
  listProductionTrackingAbnormalities,
  listProductionTrackingCards,
  listProductionTrackingItemMarks,
  listProductionTrackingQuantityChanges,
  listProductionTrackingReports,
} from '../../../api/generated/production-tracking';
import { getRequestError } from '../../../api/http';
import { rejectPagePermission } from '../../../router';
import { useAuthStore } from '../../../stores/auth';
import { useTabsStore } from '../../../stores/tabs';
import { canShowRequestError, type WorkOrderPageScope } from '../work-orders/work-order-requests';

export type TrackingCard = Awaited<ReturnType<typeof getProductionTrackingCard>>['data'];
export type TrackingCardItem = Awaited<
  ReturnType<typeof listProductionTrackingCards>
>['data']['items'][number];
export type ProductionReport = Awaited<
  ReturnType<typeof listProductionTrackingReports>
>['data']['items'][number];
export type AuxiliaryReport = Extract<ProductionReport, { reportType: 'auxiliary' }>;
export type TrackingReport = Extract<ProductionReport, { reportType: 'tracking' }>;
export type TrackingWorkbench = Awaited<ReturnType<typeof getProductionTrackingWorkbench>>['data'];
export type TrackingStep = TrackingWorkbench['steps'][number];
export type TrackingAbnormality = Awaited<
  ReturnType<typeof listProductionTrackingAbnormalities>
>['data']['items'][number];
export type TrackingQuantityChange = Awaited<
  ReturnType<typeof listProductionTrackingQuantityChanges>
>['data']['items'][number];
export type TrackingItemMark = Awaited<
  ReturnType<typeof listProductionTrackingItemMarks>
>['data']['items'][number];

type TrackingPage = 'production-tracking' | 'production-workbench' | 'production-baking-trays';

export function useTrackingPageScope(name: TrackingPage, permission: string) {
  const auth = useAuthStore();
  const generation = auth.sessionGeneration;
  const active = ref(true);
  let disposed = false;
  onActivated(() => (active.value = true));
  onDeactivated(() => (active.value = false));
  onScopeDispose(() => (disposed = true));

  const scope = {
    isCurrent: () =>
      !disposed && auth.sessionGeneration === generation && auth.hasPermission(permission),
    isActive: () => active.value,
    showReadError(cause: unknown, pageRead = false) {
      const error = getRequestError(cause);
      if (pageRead && error.status === 403) {
        rejectPagePermission(name);
        return;
      }
      showTrackingReadError(cause, scope);
    },
  };
  return { scope, active };
}

export function showTrackingReadError(cause: unknown, scope: WorkOrderPageScope): void {
  const error = getRequestError(cause);
  if (scope.isCurrent() && scope.isActive() && canShowRequestError(error)) {
    ElMessage.error({
      message: error.requestId ? `${error.message}（请求编号 ${error.requestId}）` : error.message,
      grouping: true,
    });
  }
}

export function useTrackingCloseGuard(
  name: TrackingPage | 'production-tasks',
  pending: () => 'clean' | 'dirty' | 'saving',
) {
  const unregister = useTabsStore().registerCloseGuard(name, pending);
  function warnBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault();
    event.returnValue = '';
  }
  watch(
    pending,
    (status) => {
      if (status === 'clean') window.removeEventListener('beforeunload', warnBeforeUnload);
      else window.addEventListener('beforeunload', warnBeforeUnload);
    },
    { immediate: true },
  );
  onScopeDispose(() => {
    unregister();
    window.removeEventListener('beforeunload', warnBeforeUnload);
  });
}

type CorrectableReport = ProductionReport | NonNullable<TrackingAbnormality['report']>;

export function useReportCorrectionWindow(rows: () => readonly CorrectableReport[]) {
  const now = ref(Date.now());
  function deadline(report: CorrectableReport) {
    if (!report.canCorrect) return 0;
    return 'correctionDeadline' in report
      ? Date.parse(report.correctionDeadline)
      : Date.parse(report.completedAt) + trackingReportCorrectionHours * 60 * 60 * 1000;
  }

  watch(
    rows,
    (items, _previous, cleanup) => {
      const deadlines = items.map(deadline);
      let timer: ReturnType<typeof setTimeout> | undefined;
      function schedule() {
        now.value = Date.now();
        const next = Math.min(...deadlines.filter((time) => time > now.value));
        if (Number.isFinite(next)) timer = setTimeout(schedule, next - now.value);
      }
      schedule();
      cleanup(() => clearTimeout(timer));
    },
    { immediate: true },
  );

  return (report: CorrectableReport) => deadline(report) > now.value;
}

export const lastTrackingChange = shallowRef<{ taskId: string; cardId?: string }>();

export const trackingIdPattern = /^[1-9][0-9]{0,19}$/u;
