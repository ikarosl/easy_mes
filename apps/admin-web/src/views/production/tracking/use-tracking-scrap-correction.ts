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
import { canCorrectTrackingScrap } from './tracking-presentation';
import {
  lastTrackingChange,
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

export function useTrackingScrapCorrection(props: ScrapCorrectionProps, onClose: () => void) {
  const basis = shallowRef<ScrapBasis>();
  const loading = ref(false);
  const readError = ref('');
  const stale = ref(false);
  const personnelId = ref<string | null>(null);
  const correctionLeaderId = computed(() => props.fixedPersonnelId ?? personnelId.value);
  const reason = ref('');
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
      result.currentQuantity === basis.value.card.quantity,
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
    if (current.card.taskStatus !== 'doing') return '请在任务执行中更正报废。';
    if (!canCorrectTrackingScrap(current.card)) return '当前追踪卡状态不允许更正报废。';
    return '';
  });
  const minimum = computed(() => {
    const current = basis.value;
    if (!current) return 0;
    const { card, record } = current;
    if (card.isAtLastStep && card.currentStepId === record.taskStepId) return record.quantity;
    return Math.max(0, card.activeItemMarkCount + originalIds.value.size - card.quantity);
  });
  const markCountHint = computed(() => {
    const maximum = basis.value?.record.quantity ?? 0;
    return minimum.value === maximum
      ? `请选择 ${maximum} 个实物码。`
      : `可选 ${minimum.value} 至 ${maximum} 个实物码。`;
  });
  const selectionError = computed(() =>
    basis.value &&
    (selectedMarks.size < minimum.value || selectedMarks.size > basis.value.record.quantity)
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
      props.target.editable && basis.value && !blockedReason.value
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
        '载入最新资料后，将按当前报废登记重新勾选实物码，已选组长和已填原因会保留。',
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
    if (!canSubmit.value || !(await load()) || !canSubmit.value || !basis.value) return;
    const leaderId = correctionLeaderId.value;
    if (!leaderId) return;
    const { cardId, abnormalityId } = props.target;
    const body = {
      version: basis.value.card.version,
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
