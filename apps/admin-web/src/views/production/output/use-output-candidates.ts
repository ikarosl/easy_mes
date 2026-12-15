import { trackingCardBatchLimit } from '@mes/contracts/production';
import { computed, ref, shallowRef, watch } from 'vue';
import { listProductionOutputCandidates } from '../../../api/generated/production-output';
import { getRequestError } from '../../../api/http';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';

type Candidates = Awaited<ReturnType<typeof listProductionOutputCandidates>>['data'];
type Candidate = Candidates['items'][number];

export function useOutputCandidates(props: {
  taskId: string;
  visible: boolean;
  scope: WorkOrderPageScope;
  initialCardNo?: string;
}) {
  const result = shallowRef<Candidates>();
  const selected = shallowRef(new Map<string, Candidate>());
  const chosen = computed(() => [...selected.value.values()]);
  const totalQuantity = computed(() => chosen.value.reduce((sum, card) => sum + card.quantity, 0));
  const page = ref(1);
  const pageSize = ref(10);
  const scanText = ref('');
  const loading = ref(false);
  const scanning = ref(false);
  const error = ref('');
  const stale = ref(false);
  const busy = computed(() => loading.value || scanning.value);
  const reads = useLatestReadRequest(() => {
    loading.value = false;
    scanning.value = false;
  });

  function select(cards: Candidate[], checked: boolean): void {
    const next = new Map(selected.value);
    for (const card of cards) {
      if (checked) next.set(card.cardId, card);
      else next.delete(card.cardId);
    }
    if (next.size > trackingCardBatchLimit) {
      error.value = '一次最多登记 ' + trackingCardBatchLimit + ' 盘，请分批办理。';
      return;
    }
    error.value = '';
    selected.value = next;
  }

  function hasChanged(data: Candidates): boolean {
    return (
      data.taskId !== props.taskId ||
      (result.value && data.version !== result.value.version) ||
      data.items.some((item) => {
        const previous = selected.value.get(item.cardId);
        return (
          previous &&
          (item.version !== previous.version ||
            item.trayNo !== previous.trayNo ||
            item.quantity !== previous.quantity)
        );
      })
    );
  }

  async function load(nextPage = 1, scan?: string, size = pageSize.value): Promise<void> {
    if (!props.visible || !props.scope.isCurrent() || stale.value || busy.value) return;
    const read = reads.begin(() => props.visible && props.scope.isCurrent());
    error.value = '';
    loading.value = !scan;
    scanning.value = !!scan;
    try {
      const { data } = await listProductionOutputCandidates(
        props.taskId,
        { page: nextPage, pageSize: size, scan },
        { signal: read.signal, skipErrorHandling: true },
      );
      if (!read.isCurrent()) return;
      if (hasChanged(data)) {
        stale.value = true;
        error.value = '任务或已选追踪卡有变化，请刷新后重新核对。';
        return;
      }
      if (scan) {
        const card = data.items[0];
        if (!card) error.value = '找不到可登记的追踪卡，请核对任务和卡号，或从列表选卡。';
        else if (selected.value.has(card.cardId))
          error.value = card.cardNo + ' 已选中，无需重复扫码。';
        else {
          if (result.value) {
            result.value = {
              ...result.value,
              items: result.value.items.map((row) => (row.cardId === card.cardId ? card : row)),
            };
          }
          select([card], true);
        }
        return;
      }
      result.value = data;
      page.value = data.page;
      pageSize.value = data.pageSize;
    } catch (cause) {
      if (!read.isCurrent()) return;
      const requestError = getRequestError(cause);
      error.value = requestError.requestId
        ? requestError.message + '（请求编号 ' + requestError.requestId + '）'
        : requestError.message;
    } finally {
      if (read.isCurrent()) {
        loading.value = false;
        scanning.value = false;
      }
    }
  }

  async function preselect(cardNo: string): Promise<void> {
    const card = result.value?.items.find((item) => item.cardNo === cardNo);
    if (card) select([card], true);
    else await load(1, cardNo);
  }

  let initialCardNo = props.initialCardNo;
  async function refresh(): Promise<void> {
    reads.invalidate();
    stale.value = false;
    scanText.value = '';
    result.value = undefined;
    selected.value = new Map();
    await load();
    if (result.value && initialCardNo) {
      const cardNo = initialCardNo;
      initialCardNo = undefined;
      await preselect(cardNo);
    }
  }

  watch(
    () => props.visible,
    (visible) => {
      if (!visible) reads.invalidate();
      else if (!result.value) void refresh();
    },
    { immediate: true },
  );

  return {
    result,
    selected,
    chosen,
    totalQuantity,
    page,
    pageSize,
    scanText,
    busy,
    loading,
    scanning,
    error,
    stale,
    select,
    load,
    refresh,
  };
}
