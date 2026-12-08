import { computed, shallowRef, watch } from 'vue';
import { listTrackingPersonnelOptions } from '../../../api/generated/identity-personnel';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { trackingIdPattern } from './tracking-requests';

type OperatorKey = { id: string; code: string };
export type WorkbenchRecentOperator = OperatorKey & { name: string };

const limit = 5;

function storageKey(userId: string): string {
  return `easy-mes:workbench:recent-operators:${userId}`;
}

function isOperatorKey(value: unknown): value is OperatorKey {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    trackingIdPattern.test(value.id) &&
    'code' in value &&
    typeof value.code === 'string' &&
    value.code.length > 0 &&
    value.code.length <= 64
  );
}

function readOperatorKeys(userId: string): OperatorKey[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isOperatorKey).slice(0, limit) : [];
  } catch {
    return [];
  }
}

async function findEnabledOperator(
  operator: OperatorKey,
  signal: AbortSignal,
): Promise<WorkbenchRecentOperator | undefined> {
  const pageSize = 100;
  try {
    for (let page = 1; ; page += 1) {
      const { data } = await listTrackingPersonnelOptions(
        { keyword: operator.code, category: 'operator', page, pageSize },
        { signal, skipErrorHandling: true },
      );
      const match = data.items.find(
        (item) => item.id === operator.id && item.code === operator.code,
      );
      if (match || page * pageSize >= data.total) return match;
    }
  } catch {
    // 便捷选项查询失败时，操作工仍可通过选择器搜索。
    return undefined;
  }
}

export function useWorkbenchRecentOperators(
  userId: () => string | undefined,
  enabled: () => boolean,
) {
  const keys = shallowRef<OperatorKey[]>([]);
  const available = shallowRef(new Map<string, WorkbenchRecentOperator>());
  const reads = useLatestReadRequest(() => undefined);
  const recentOperators = computed(() =>
    keys.value.flatMap(({ id }) => {
      const operator = available.value.get(id);
      return operator ? [operator] : [];
    }),
  );

  async function refreshRecentOperators(): Promise<void> {
    const account = userId();
    if (!account || !enabled() || !reads.isActive() || !keys.value.length) return;
    const read = reads.begin(() => userId() === account && enabled());
    const requested = keys.value;
    const found = await Promise.all(
      requested.map((operator) => findEnabledOperator(operator, read.signal)),
    );
    if (!read.isCurrent()) return;
    const next = new Map(available.value);
    requested.forEach(({ id }) => next.delete(id));
    found.forEach((operator) => {
      if (operator) next.set(operator.id, operator);
    });
    available.value = next;
  }

  function rememberOperator(operator: WorkbenchRecentOperator): void {
    const account = userId();
    if (!account) return;
    const { id, code } = operator;
    keys.value = [{ id, code }, ...keys.value.filter((item) => item.id !== id)].slice(0, limit);
    const next = new Map(available.value);
    next.set(id, operator);
    const retained = keys.value.map((item) => item.id);
    available.value = new Map([...next].filter(([candidateId]) => retained.includes(candidateId)));
    try {
      window.localStorage.setItem(storageKey(account), JSON.stringify(keys.value));
    } catch {
      // 浏览器限制存储时保留本次打开工作台期间的便捷选项。
    }
  }

  watch(
    userId,
    (account) => {
      reads.invalidate();
      keys.value = account ? readOperatorKeys(account) : [];
      available.value = new Map();
    },
    { immediate: true },
  );
  watch(
    [userId, enabled],
    ([, active]) => {
      if (active) void refreshRecentOperators();
      else reads.invalidate();
    },
    { immediate: true },
  );
  return { recentOperators, rememberOperator, refreshRecentOperators };
}
