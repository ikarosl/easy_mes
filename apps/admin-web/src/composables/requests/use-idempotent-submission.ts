import { IDEMPOTENCY_KEY_HEADER } from '@mes/request';
import { ElMessage } from 'element-plus';
import { ref, watch } from 'vue';
import { showFinalRequestError } from '../../api/error-handler';
import { ApiRequestError, getRequestError } from '../../api/http';
import { RouteMessageBox } from '../../utils/route-message-box';

export interface SubmissionScope {
  isCurrent(): boolean;
  isActive(): boolean;
}

function canShowRequestError(error: ApiRequestError): boolean {
  return (
    (error.status !== 401 || error.code === 'SESSION_REFRESH_UNAVAILABLE') &&
    error.code !== 'SESSION_CHANGED'
  );
}

interface Options {
  headers: Record<string, string>;
  onAuthenticatedSend: () => void;
  skipErrorHandling: true;
}
type Send<T> = (options: Options) => Promise<{ data: T }>;
interface Submission<T> {
  send: Send<T>;
  key: string;
  createdAt: number;
}

const retryWindow = 12 * 60 * 60 * 1000;

function newKey(): string {
  return (
    globalThis.crypto.randomUUID?.() ??
    Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
  );
}

export function useSubmissionErrorNotice<T>(scope: SubmissionScope, display: (error: T) => void) {
  let pending: T | undefined;

  function clear(): void {
    pending = undefined;
  }

  watch(
    [scope.isActive, scope.isCurrent],
    ([active, isCurrent]) => {
      if (!isCurrent) clear();
      if (!active || pending === undefined) return;
      const error = pending;
      clear();
      display(error);
    },
    { flush: 'post' },
  );

  function show(error: T): void {
    if (!scope.isCurrent()) return;
    if (scope.isActive()) {
      clear();
      display(error);
    } else {
      pending = error;
    }
  }

  return { show, clear };
}

export function useIdempotentSubmission<T>(
  scope: SubmissionScope,
  confirmData?: (data: T) => boolean,
  errorPresentation?: 'global' | 'transport',
  isConfirmedRejection?: (error: ApiRequestError) => boolean,
) {
  const submitting = ref(false);
  const failure = ref('');
  const conflict = ref(false);
  const rejectionCode = ref<string>();
  const unconfirmed = ref(false);
  const retryable = ref(false);
  const errorNotice = errorPresentation
    ? useSubmissionErrorNotice<ApiRequestError>(scope, (error) =>
        showFinalRequestError(error, 'POST'),
      )
    : undefined;
  let current: Submission<T> | undefined;

  function reset(): void {
    if (submitting.value) return;
    failure.value = '';
    conflict.value = false;
    rejectionCode.value = undefined;
    unconfirmed.value = false;
    retryable.value = false;
    current = undefined;
    errorNotice?.clear();
  }

  async function run(submission: Submission<T>, retrying: boolean): Promise<T | undefined> {
    submitting.value = true;
    let sent = false;
    try {
      const { data } = await submission.send({
        headers: { [IDEMPOTENCY_KEY_HEADER]: submission.key },
        skipErrorHandling: true,
        onAuthenticatedSend: () => (sent = true),
      });
      if (!scope.isCurrent()) return;
      if (!data || (confirmData && !confirmData(data))) {
        sent = true;
        throw new ApiRequestError('无法读取办理结果。', { isIndeterminate: true });
      }
      submitting.value = false;
      reset();
      return data;
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (!canShowRequestError(error)) return;
      const transportFailure =
        error.isIndeterminate ||
        error.status === 408 ||
        error.status >= 500 ||
        error.code === 'SESSION_REFRESH_UNAVAILABLE';
      if (error.code === 'IDEMPOTENCY_CONFLICT' || error.code === 'IDEMPOTENCY_RESULT_CORRUPT') {
        failure.value = '无法用原请求确认结果，请先核对原记录。';
        unconfirmed.value = true;
        retryable.value = false;
      } else if (
        !isConfirmedRejection?.(error) &&
        (retrying || (sent && (error.isIndeterminate || error.status === 408)))
      ) {
        failure.value = '办理结果待确认。可重试原请求，也可先核对原记录。';
        unconfirmed.value = true;
        retryable.value = true;
        if (!errorPresentation && !retrying && scope.isActive())
          ElMessage.warning({ message: failure.value, grouping: true });
      } else {
        current = undefined;
        unconfirmed.value = false;
        retryable.value = false;
        rejectionCode.value = error.code;
        conflict.value = error.code === 'CONCURRENT_MODIFICATION';
        failure.value = conflict.value
          ? '记录已有更新，请刷新并核对后再提交。'
          : errorPresentation === 'transport' && transportFailure
            ? ''
            : error.message;
      }
      if (error.requestId && failure.value) failure.value += `（请求编号 ${error.requestId}）`;
      if (errorPresentation === 'global' || transportFailure) errorNotice?.show(error);
    } finally {
      submitting.value = false;
    }
  }

  async function submit(send: Send<T>): Promise<T | undefined> {
    if (submitting.value || unconfirmed.value || conflict.value || !scope.isCurrent()) return;
    reset();
    current = { send, key: newKey(), createdAt: Date.now() };
    return run(current, false);
  }

  async function retry(): Promise<T | undefined> {
    if (!current || !retryable.value || submitting.value || !scope.isCurrent()) return;
    if (Date.now() - current.createdAt >= retryWindow) {
      retryable.value = false;
      failure.value = '已超过原请求的重试时限，请核对原记录。';
      return;
    }
    return run(current, true);
  }

  async function confirmDiscard(dirty: boolean): Promise<boolean> {
    if (submitting.value || !scope.isActive() || !scope.isCurrent()) return false;
    if (!dirty && !unconfirmed.value) return true;
    const confirmed = await RouteMessageBox.confirm(
      unconfirmed.value
        ? '请先核对本次办理是否已生效。确认已核对并放弃当前提交？'
        : '关闭会放弃本次输入。',
      unconfirmed.value ? '放弃待核对的提交' : '放弃草稿',
      { type: 'warning', confirmButtonText: '放弃', cancelButtonText: '保留' },
    ).then(
      () => true,
      () => false,
    );
    return confirmed && scope.isCurrent() && scope.isActive() && !submitting.value;
  }

  return {
    submitting,
    failure,
    conflict,
    rejectionCode,
    unconfirmed,
    retryable,
    submit,
    retry,
    reset,
    confirmDiscard,
  };
}
