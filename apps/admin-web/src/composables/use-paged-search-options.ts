import { defaultKeywordLimit, textLength } from '@mes/contracts/text';
import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, watch } from 'vue';
import { useLatestReadRequest } from './requests/use-latest-read-request';

interface PageQuery {
  keyword?: string;
  page: number;
  pageSize: number;
}

interface PagedSearch<T> {
  fetchPage(query: PageQuery, signal: AbortSignal): Promise<{ items: T[]; total: number }>;
  active(): boolean;
  pageSize?: number;
  keywordLimit?: number;
  onError?(cause: unknown): void;
}

export function usePagedSearchOptions<T extends { id: string }>(source: PagedSearch<T>) {
  const items = shallowRef<T[]>([]);
  const loading = ref(false);
  const failed = ref(false);
  const pageSize = source.pageSize ?? 20;
  const keywordLimit = source.keywordLimit ?? defaultKeywordLimit;
  const page = ref(0);
  const total = ref(0);
  const hasMore = computed(() => page.value * pageSize < total.value);
  let keyword = '';
  let failedPage = 1;
  const reads = useLatestReadRequest(() => {
    loading.value = false;
  });
  watch(source.active, (active) => {
    if (!active) reads.invalidate();
  });

  async function load(nextPage: number): Promise<void> {
    if (!source.active() || !reads.isActive()) return;
    if (textLength(keyword) > keywordLimit) {
      reads.invalidate();
      failed.value = false;
      ElMessage.warning({ message: `查询关键字最多 ${keywordLimit} 个字符。`, grouping: true });
      return;
    }
    const read = reads.begin(source.active);
    failed.value = false;
    loading.value = true;
    try {
      const result = await source.fetchPage(
        { keyword: keyword || undefined, page: nextPage, pageSize },
        read.signal,
      );
      if (!read.isCurrent()) return;
      if (
        !Array.isArray(result?.items) ||
        !Number.isSafeInteger(result.total) ||
        result.total < 0
      ) {
        throw new Error('候选列表响应格式有误');
      }
      if (nextPage === 1) {
        items.value = result.items;
      } else {
        const byId = new Map(items.value.map((item) => [item.id, item]));
        for (const item of result.items) byId.set(item.id, item);
        items.value = [...byId.values()];
      }
      total.value = result.total;
      page.value = nextPage;
    } catch (cause) {
      if (!read.isCurrent()) return;
      failed.value = true;
      failedPage = nextPage;
      source.onError?.(cause);
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function reset(term: string) {
    keyword = term;
    items.value = [];
    page.value = 0;
    total.value = 0;
  }
  function open() {
    if (keyword) reset('');
    return load(1);
  }
  function search(input: string) {
    const term = input.trim();
    if (term === keyword) return;
    reset(term);
    return load(1);
  }
  function refresh() {
    return load(failed.value ? failedPage : 1);
  }
  function loadMore() {
    if (hasMore.value && !loading.value) return load(page.value + 1);
  }
  return { items, loading, failed, hasMore, open, search, refresh, loadMore };
}
