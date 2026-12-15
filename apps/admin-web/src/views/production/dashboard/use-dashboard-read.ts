import { shallowReactive } from 'vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';

import { getRequestError } from '../../../api/http';
import { useAuthStore } from '../../../stores/auth';

// 一块图表的查询失败时，其余图表仍能单独查看和刷新。
export function useDashboardRead<T>({
  keepPreviousData = false,
}: { keepPreviousData?: boolean } = {}): {
  state: { data: T | null; loading: boolean; error: string };
  load: (read: (signal: AbortSignal) => Promise<{ data: T }>) => Promise<T | undefined>;
  clear: () => void;
} {
  const state = shallowReactive<{ data: T | null; loading: boolean; error: string }>({
    data: null,
    loading: false,
    error: '',
  });
  const auth = useAuthStore();
  const request = useLatestReadRequest(() => {
    if (state.loading) state.error = '加载已中断，请重新查询';
    state.loading = false;
  });
  const load = async (
    read: (signal: AbortSignal) => Promise<{ data: T }>,
  ): Promise<T | undefined> => {
    if (!request.isActive()) return;
    const generation = auth.sessionGeneration;
    const current = request.begin(() => auth.sessionGeneration === generation);
    state.loading = true;
    state.error = '';
    if (!keepPreviousData) state.data = null;
    try {
      const { data } = await read(current.signal);
      if (current.isCurrent()) {
        state.data = data;
        return data;
      }
    } catch (error) {
      if (current.isCurrent()) state.error = getRequestError(error).message;
    } finally {
      if (current.isCurrent()) state.loading = false;
    }
  };
  return {
    state,
    load,
    clear: () => {
      request.invalidate();
      state.data = null;
      state.error = '';
    },
  };
}
