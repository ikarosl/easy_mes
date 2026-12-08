import { computed, onScopeDispose, ref, watch } from 'vue';
import { getRequestError } from '../api/http';
import { useTabsStore } from '../stores/tabs';
import { RouteMessageBox } from '../utils/route-message-box';
import { useIdempotentSubmission } from './requests/use-idempotent-submission';
import { useLatestReadRequest } from './requests/use-latest-read-request';

interface BomDialogOptions<Data, Result> {
  label: string;
  routeName: string;
  visible(): boolean;
  current(): boolean;
  dirty(): boolean;
  read(signal: AbortSignal): Promise<Data>;
  apply(data: Data): void;
  close(): void;
  resultMatches(result: Result): boolean;
  saved(result: Result): void;
}

export function useBomDialog<Data, Result>(options: BomDialogOptions<Data, Result>) {
  const loading = ref(false);
  const loaded = ref(false);
  const readError = ref('');
  const confirming = ref(false);
  let disposed = false;
  const current = () => !disposed && options.current();
  const active = () => current() && options.visible();
  const submission = useIdempotentSubmission<Result>(
    { isActive: active, isCurrent: current },
    options.resultMatches,
    'transport',
  );
  const { submitting, unconfirmed, conflict } = submission;
  const needsReload = computed(() => unconfirmed.value || conflict.value);
  const dirty = computed(() => options.dirty() || unconfirmed.value);
  const reads = useLatestReadRequest(() => (loading.value = false));
  const editable = computed(
    () =>
      loaded.value &&
      !readError.value &&
      !loading.value &&
      !needsReload.value &&
      !confirming.value &&
      !submitting.value,
  );

  const unregister = useTabsStore().registerCloseGuard(options.routeName, () => {
    if (submitting.value) return 'saving';
    return dirty.value ? 'dirty' : 'clean';
  });

  function warnBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault();
    event.returnValue = '';
  }

  watch(
    () => dirty.value || submitting.value,
    (pending) => {
      if (pending) window.addEventListener('beforeunload', warnBeforeUnload);
      else window.removeEventListener('beforeunload', warnBeforeUnload);
    },
  );
  onScopeDispose(() => {
    disposed = true;
    unregister();
    window.removeEventListener('beforeunload', warnBeforeUnload);
  });

  async function load(): Promise<void> {
    if (!active() || !reads.isActive() || loading.value || submitting.value) return;
    const request = reads.begin(active);
    loading.value = true;
    readError.value = '';
    try {
      const data = await options.read(request.signal);
      if (!request.isCurrent()) return;
      options.apply(data);
      loaded.value = true;
      submission.reset();
    } catch (cause) {
      if (!request.isCurrent()) return;
      const error = getRequestError(cause);
      readError.value =
        error.status === 403
          ? error.message
          : loaded.value
            ? `${options.label}刷新失败，当前显示上次读取的内容。`
            : `${options.label}未加载，请重试。`;
    } finally {
      if (request.isCurrent()) loading.value = false;
    }
  }

  watch(
    options.visible,
    (visible) => {
      if (!visible) reads.invalidate();
      else if (!loaded.value && !readError.value) void load();
    },
    { immediate: true },
  );

  async function confirmDiscard(message: string): Promise<boolean> {
    if (!active() || submitting.value || confirming.value) return false;
    if (!dirty.value) return true;
    confirming.value = true;
    try {
      await RouteMessageBox.confirm(message, '放弃未保存的修改', {
        type: 'warning',
        confirmButtonText: '放弃修改',
        cancelButtonText: '继续保留',
      });
      return !disposed && active();
    } catch {
      return false;
    } finally {
      confirming.value = false;
    }
  }

  async function reload(): Promise<void> {
    const message = unconfirmed.value
      ? '重新加载会放弃本次输入。加载后请核对本次保存结果。'
      : '重新加载将放弃当前输入，确定继续吗？';
    if (await confirmDiscard(message)) await load();
  }

  async function close(): Promise<void> {
    const message = unconfirmed.value
      ? '保存结果待确认。关闭后，请重新打开此记录并核对保存结果。'
      : '当前修改尚未保存，确定关闭吗？';
    if (await confirmDiscard(message)) options.close();
  }

  async function save(write: Parameters<typeof submission.submit>[0]): Promise<void> {
    if (!editable.value || !active()) return;
    const result = await submission.submit(write);
    if (current() && result !== undefined) options.saved(result);
  }

  async function retry(): Promise<void> {
    if (!active() || confirming.value || loading.value) return;
    const result = await submission.retry();
    if (current() && result !== undefined) options.saved(result);
  }

  return {
    loading,
    loaded,
    readError,
    saveError: submission.failure,
    needsReload,
    unconfirmed,
    retryable: submission.retryable,
    submitting,
    editable,
    reload,
    close,
    save,
    retry,
  };
}
