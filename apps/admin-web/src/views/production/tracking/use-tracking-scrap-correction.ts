import { workOrderQuantityMax } from '@mes/contracts/production';
import { parseProductionQuantity } from '../production-quantity';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowReactive, shallowRef, watch } from 'vue';
import type { TrackingScrappedItemMarkDto } from '../../../api/generated/api.schemas';
import {
  correctProductionTrackingScrap,
  getProductionTrackingAbnormality,
  getProductionTrackingCard,
  listProductionTrackingItemMarks,
} from '../../../api/generated/production-tracking';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { RouteMessageBox } from '../../../utils/route-message-box';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { normalizeTrackingItemMarkCode } from './tracking-item-mark-code';
import { isMarkQueryTooLong } from './tracking-scan';
import { canCorrectTrackingScrap } from './tracking-presentation';
import {
  lastTrackingChange,
  useReportCorrectionWindow,
  useTrackingCloseGuard,
  type TrackingAbnormality,
  type TrackingCard,
} from './tracking-requests';
import { useTrackingRecords } from './use-tracking-records';
import { useTrackingSubmission } from './use-tracking-submission';

export interface TrackingScrapTarget {
  cardId: string;
  cardNo: string;
  abnormalityId: string;
  editable: boolean;
  itemMarkId?: string;
}

interface ScrapCorrectionProps {
  target: TrackingScrapTarget;
  canOperate: boolean;
  visible: boolean;
  scope: WorkOrderPageScope;
  routeName: 'production-tracking' | 'production-workbench';
  fixedPersonnelId?: string | null;
}

interface ScrapBasis {
  card: TrackingCard;
  record: TrackingAbnormality;
}

type SelectedMark = Pick<TrackingScrappedItemMarkDto, 'itemMarkId' | 'markCode'>;

function needsReportReview(report: NonNullable<TrackingAbnormality['report']>): boolean {
  return report.quantitiesCorrected || report.actualScrapQuantity !== report.scrapQuantity;
}

export function useTrackingScrapCorrection(props: ScrapCorrectionProps, onClose: () => void) {
  const basis = shallowRef<ScrapBasis>();
  const loading = ref(false);
  const readError = ref('');
  const stale = ref(false);
  const personnelId = ref<string | null>(null);
  const correctionLeaderId = computed(() => props.fixedPersonnelId ?? personnelId.value);
  const reason = ref('');
  const quantityText = ref('');
  const quantity = computed(() => parseProductionQuantity(quantityText.value, 0));
  const remaining = computed(() => {
    const current = basis.value;
    return !current || quantity.value === null
      ? null
      : current.card.quantity + current.record.quantity - quantity.value;
  });
  const hasPendingNextStep = computed(() => {
    const current = basis.value;
    return (
      current?.card.visits.some(
        (visit) => visit.id !== current.record.visitId && !visit.completedAt,
      ) ?? false
    );
  });
  const quantityError = computed(() => {
    if (!basis.value) return '';
    if (remaining.value === null) return '请填写 0 至 99,999,999 的整数。';
    if (remaining.value < 0) return '报废量过大，更正后的盘量不能小于 0。';
    if (remaining.value === 0 && hasPendingNextStep.value)
      return '下一道工序已到站，更正后至少要剩 1 件。请核对两道工序的报废量。';
    if (remaining.value > workOrderQuantityMax) return '更正后的盘量不能超过 99,999,999。';
    return '';
  });
  const correctReport = ref(false);
  const canCorrectReport = useReportCorrectionWindow(() => {
    const report = basis.value?.record.report;
    return report ? [report] : [];
  });
  const reportPreview = computed(() => {
    const record = basis.value?.record;
    if (
      !record?.report ||
      quantity.value === null ||
      quantity.value === record.quantity ||
      quantityError.value
    )
      return null;
    const { report } = record;
    // 同一作业可有多次报废，历史报工也可能已单独更正过。
    const scrapQuantity = report.actualScrapQuantity - record.quantity + quantity.value;
    const reportedQuantity = report.reportedQuantity + report.scrapQuantity - scrapQuantity;
    let unavailable = '';
    if (scrapQuantity === report.scrapQuantity)
      unavailable = '更正后本工序的报废量合计与报工记录相同，无需更正报工。';
    else if (!canCorrectReport(report)) unavailable = '已过报工更正期限。此次更正不改变报工记录。';
    else if (
      scrapQuantity > workOrderQuantityMax ||
      reportedQuantity < 0 ||
      reportedQuantity > workOrderQuantityMax
    )
      unavailable = '按本站报废量合计重算后，报工数量超出范围。请另行核对报工记录。';
    return {
      report,
      scrapQuantity,
      reportedQuantity,
      unavailable,
      needsReview: needsReportReview(report),
    };
  });
  const includeReport = computed(
    () => correctReport.value && reportPreview.value?.unavailable === '',
  );
  const hasMarks = computed(() =>
    Boolean(basis.value?.card.activeItemMarkCount || originalMarks.value.length),
  );
  function cancelScrap() {
    if (locked.value || basis.value?.record.quantityBlockedReason) return;
    quantityText.value = '0';
    selectedMarks.clear();
  }
  const markKeyword = ref('');
  const appliedKeyword = ref('');
  const selectedMarks = shallowReactive(new Map<string, SelectedMark>());
  const originalMarks = computed(() => basis.value?.record.scrappedItemMarks ?? []);
  const originalIds = computed(() => new Set(originalMarks.value.map((mark) => mark.itemMarkId)));
  const addedMarks = computed(() =>
    [...selectedMarks.values()].filter((mark) => !originalIds.value.has(mark.itemMarkId)),
  );
  const changed = computed(
    () =>
      (!!basis.value && quantity.value !== basis.value.record.quantity) ||
      selectedMarks.size !== originalIds.value.size ||
      originalMarks.value.some(({ itemMarkId }) => !selectedMarks.has(itemMarkId)),
  );
  const dirty = computed(
    () =>
      props.target.editable && (Boolean(personnelId.value || reason.value.trim()) || changed.value),
  );
  const reads = useLatestReadRequest(() => (loading.value = false));
  const mutation = useTrackingSubmission<
    Awaited<ReturnType<typeof correctProductionTrackingScrap>>['data']
  >(props.scope, (result) =>
    Boolean(
      basis.value &&
      result.id === props.target.abnormalityId &&
      result.cardId === props.target.cardId &&
      result.cardVersion > basis.value.card.version &&
      result.currentQuantity === remaining.value,
    ),
  );
  const { submitting, unconfirmed, conflict } = mutation;
  const locked = computed(
    () =>
      loading.value ||
      Boolean(readError.value) ||
      submitting.value ||
      unconfirmed.value ||
      conflict.value ||
      stale.value,
  );
  const blockedReason = computed(() => {
    const current = basis.value;
    if (!current) return '';
    if (props.target.itemMarkId && !originalIds.value.has(props.target.itemMarkId))
      return '该实物码已不属于这笔报废登记，请刷新刻码记录。';
    if (!props.target.editable) return '';
    if (!props.canOperate) return '当前账号没有更正报废的权限。';
    if (current.record.hasLaterCompletedVisit) return '后续工序已报工，不能更正这笔报废。';
    if (current.card.taskStatus !== 'doing') return '请在任务执行中更正报废。';
    if (!canCorrectTrackingScrap(current.card)) return '当前追踪卡状态不允许更正报废。';
    return '';
  });
  const minimum = computed(() => {
    const current = basis.value;
    if (!current) return 0;
    const { card } = current;
    return Math.max(0, card.activeItemMarkCount + originalIds.value.size - (remaining.value ?? 0));
  });
  const markCountHint = computed(() => {
    const maximum = quantity.value ?? 0;
    return minimum.value === maximum
      ? `请选择 ${maximum} 个实物码。`
      : `可选 ${minimum.value} 至 ${maximum} 个实物码。`;
  });
  const selectionError = computed(() =>
    basis.value &&
    (selectedMarks.size < minimum.value || selectedMarks.size > (quantity.value ?? 0))
      ? markCountHint.value
      : '',
  );
  const canSubmit = computed(
    () =>
      props.visible &&
      props.target.editable &&
      Boolean(basis.value && correctionLeaderId.value && reason.value.trim()) &&
      !locked.value &&
      !blockedReason.value &&
      changed.value &&
      !quantityError.value &&
      !selectionError.value,
  );
  useTrackingCloseGuard(props.routeName, () =>
    submitting.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean',
  );

  const marks = useTrackingRecords({
    scope: props.scope,
    visible: () => props.visible,
    resetOnSourceChange: true,
    sourceKey: () =>
      props.target.editable && basis.value && hasMarks.value && !blockedReason.value
        ? `${basis.value.card.id}:${basis.value.card.version}`
        : undefined,
    fetchPage: (page, pageSize, signal) =>
      listProductionTrackingItemMarks(
        {
          cardId: props.target.cardId,
          status: 'active',
          keyword: appliedKeyword.value || undefined,
          page,
          pageSize,
        },
        { signal, skipErrorHandling: true },
      ),
    onError: () => undefined,
  });

  function chooseMark(mark: SelectedMark, checked: boolean): void {
    if (locked.value || blockedReason.value) return;
    if (checked) selectedMarks.set(mark.itemMarkId, mark);
    else selectedMarks.delete(mark.itemMarkId);
  }

  function searchMarks(): void {
    if (isMarkQueryTooLong(markKeyword.value)) return;
    markKeyword.value = normalizeTrackingItemMarkCode(markKeyword.value);
    appliedKeyword.value = markKeyword.value;
    marks.changePage(1);
  }

  async function load(replace = false): Promise<boolean> {
    const target = props.target;
    if (
      !props.visible ||
      !props.scope.isCurrent() ||
      !props.scope.isActive() ||
      !reads.isActive() ||
      loading.value ||
      submitting.value
    )
      return false;
    const read = reads.begin(
      () => props.visible && props.scope.isCurrent() && props.target === target,
    );
    const options = { signal: read.signal, skipErrorHandling: true };
    loading.value = true;
    readError.value = '';
    try {
      // Read the card's version before the marks so that later edits invalidate this basis.
      const { data: card } = await getProductionTrackingCard(target.cardId, options);
      if (!read.isCurrent()) return false;
      const { data: record } = await getProductionTrackingAbnormality(
        target.cardId,
        target.abnormalityId,
        options,
      );
      if (!read.isCurrent()) return false;
      if (
        card.id !== target.cardId ||
        record.id !== target.abnormalityId ||
        record.cardId !== card.id ||
        record.resolution !== 'scrap' ||
        !Array.isArray(record.scrappedItemMarks)
      ) {
        readError.value = '无法读取这笔报废登记，请刷新后核对。';
        return false;
      }
      const previous = basis.value;
      if (
        target.editable &&
        previous &&
        !replace &&
        (previous.card.version !== card.version || previous.card.taskStatus !== card.taskStatus)
      ) {
        stale.value = true;
        return false;
      }
      basis.value = { card, record };
      if (target.editable && (!previous || replace)) {
        quantityText.value = String(record.quantity);
        correctReport.value = Boolean(
          record.report?.canCorrect && !needsReportReview(record.report),
        );
        selectedMarks.clear();
        for (const mark of record.scrappedItemMarks) selectedMarks.set(mark.itemMarkId, mark);
        stale.value = false;
        mutation.reset();
      }
      return true;
    } catch {
      if (read.isCurrent()) readError.value = '报废登记未加载，请刷新资料重试。';
      return false;
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  async function refreshBasis(replace: boolean): Promise<void> {
    const previousVersion = basis.value?.card.version;
    if ((await load(replace)) && basis.value?.card.version === previousVersion)
      void marks.refresh();
  }

  async function reloadBasis(): Promise<void> {
    if (unconfirmed.value) return;
    const replace = stale.value || conflict.value || !changed.value;
    if (replace && changed.value) {
      const confirmed = await RouteMessageBox.confirm(
        '将重新载入报废量、所选实物码和报工更正选项，保留已选组长和已填原因。',
        '重新核对报废登记',
        { type: 'warning', confirmButtonText: '载入最新资料', cancelButtonText: '保留当前输入' },
      ).then(
        () => true,
        () => false,
      );
      if (!confirmed) return;
    }
    await refreshBasis(replace);
  }

  async function requestClose(): Promise<void> {
    if (await mutation.confirmDiscard(dirty.value)) onClose();
  }

  async function discardSubmission(): Promise<void> {
    if (!(await mutation.confirmDiscard(false))) return;
    mutation.reset();
    await refreshBasis(true);
  }

  function accept(result: { cardId: string } | undefined): void {
    if (!result || !basis.value) return;
    lastTrackingChange.value = { cardId: result.cardId, taskId: basis.value.card.taskId };
    if (props.visible) ElMessage.success('报废已更正');
    onClose();
  }

  async function submit(): Promise<void> {
    const requestedReport = includeReport.value;
    if (!canSubmit.value || !(await load()) || !canSubmit.value || !basis.value) return;
    if (requestedReport !== includeReport.value) {
      ElMessage.warning('报工更正条件已变化，请核对后重新确认。');
      return;
    }
    const leaderId = correctionLeaderId.value;
    if (!leaderId || quantity.value === null) return;
    const { cardId, abnormalityId } = props.target;
    const body = {
      version: basis.value.card.version,
      quantity: quantity.value,
      correctReport: requestedReport,
      personnelId: leaderId,
      scrappedItemMarkIds: [...selectedMarks.keys()],
      reason: reason.value.trim(),
    };
    accept(
      await mutation.submit((options) =>
        correctProductionTrackingScrap(cardId, abnormalityId, body, options),
      ),
    );
  }

  async function retry(): Promise<void> {
    if (props.visible && props.canOperate) accept(await mutation.retry());
  }

  watch(
    () => props.visible,
    (visible) => {
      if (!visible) reads.invalidate();
      else if (!basis.value && !readError.value) void load();
    },
    { immediate: true },
  );

  return {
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
    mutation,
    canSubmit,
    chooseMark,
    searchMarks,
    reloadBasis,
    requestClose,
    discardSubmission,
    submit,
    retry,
  };
}
