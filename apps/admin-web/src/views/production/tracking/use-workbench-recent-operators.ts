import { personnelTextLimit } from '@mes/contracts/personnel';
import { textLength } from '@mes/contracts/text';
import { computed, shallowRef, watch } from 'vue';
import { listTrackingPersonnelOptions } from '../../../api/generated/identity-personnel';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { trackingIdPattern } from './tracking-requests';

export type WorkbenchPersonKey = { id: string; code: string };
export type WorkbenchRecentOperator = WorkbenchPersonKey & { name: string };

const limit = 5;

function storageKey(userId: string): string {
  return `easy-mes:workbench:recent-operators:${userId}`;
}

export function isWorkbenchPersonKey(value: unknown): value is WorkbenchPersonKey {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    trackingIdPattern.test(value.id) &&
    (value.id.length < 20 || value.id <= '18446744073709551615') &&
    'code' in value &&
    typeof value.code === 'string' &&
    value.code.length > 0 &&
    textLength(value.code) <= personnelTextLimit.code
  );
}

function readOperatorKeys(userId: string): WorkbenchPersonKey[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isWorkbenchPersonKey).slice(0, limit) : [];
  } catch {
    return [];
  }
}

async function findEnabledPeople(
  people: readonly WorkbenchPersonKey[],
  signal: AbortSignal,
  category?: 'leader',
): Promise<WorkbenchRecentOperator[]> {
  const ids = [...new Set(people.map((person) => person.id))];
  if (!ids.length) return [];
  try {
    const { data } = await listTrackingPersonnelOptions(
      { ids: ids.join(','), category, page: 1, pageSize: ids.length },
      { signal, skipErrorHandling: true },
    );
    return data.items.filter((item) =>
      people.some((person) => item.id === person.id && item.code === person.code),
    );
  } catch {
    // 查询失败时仍可手动搜索人员。
    return [];
  }
}

export async function findEnabledPerson(
  person: WorkbenchPersonKey,
  signal: AbortSignal,
  category?: 'leader',
): Promise<WorkbenchRecentOperator | undefined> {
  return (await findEnabledPeople([person], signal, category))[0];
}

export function useWorkbenchRecentOperators(
  userId: () => string | undefined,
  enabled: () => boolean,
) {
  const keys = shallowRef<WorkbenchPersonKey[]>([]);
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
    // 最近操作员可包含启用的组长，只有恢复登记组长时才限定类别。
    const found = await findEnabledPeople(requested, read.signal);
    if (!read.isCurrent()) return;
    const next = new Map(available.value);
    requested.forEach(({ id }) => next.delete(id));
    found.forEach((operator) => next.set(operator.id, operator));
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
