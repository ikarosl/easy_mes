import { IDEMPOTENCY_KEY_HEADER } from '@mes/request';
import { ElMessage } from 'element-plus';
import { ref } from 'vue';
import { getRequestError } from '../../../api/http';
import { canShowRequestError, type WorkOrderPageScope } from '../work-orders/work-order-requests';
import { requireProductionTask, type ProductionTask } from './task-requests';

interface Options {
  headers: Record<string, string>;
  onAuthenticatedSend: () => void;
  skipErrorHandling: true;
}

type TaskMutation = (options: Options) => Promise<{ data: ProductionTask }>;
type FailureKind = 'conflict' | 'unconfirmed' | 'rejected' | 'blocked';

interface Submission {
  send: TaskMutation;
  taskId?: string;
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

export function useTaskSubmission(scope: WorkOrderPageScope) {
  const submitting = ref(false);
  const failure = ref<{ kind: FailureKind; message: string; code?: string }>();
  const retryable = ref(false);
  let current: Submission | undefined;

  function clearFailure(): void {
    failure.value = undefined;
    retryable.value = false;
    current = undefined;
  }

  async function submit(send: TaskMutation, taskId?: string) {
    if (submitting.value || !scope.isCurrent()) return;
    if (failure.value && failure.value.kind !== 'rejected') return;
    const submission = {
      send,
      key: newKey(),
      taskId,
      createdAt: Date.now(),
    };
    return run(submission, false);
  }

  async function retry() {
    if (!current || !retryable.value || submitting.value || !scope.isCurrent()) return;
    if (Date.now() - current.createdAt >= retryWindow) {
      retryable.value = false;
      failure.value = { kind: 'blocked', message: '已超过原请求的重试时限，请核对任务当前结果。' };
      return;
    }
    return run(current, true);
  }

  async function run(submission: Submission, retrying: boolean) {
    if (!retrying) clearFailure();
    current = submission;
    submitting.value = true;
    let sent = false;
    try {
      const { data } = await submission.send({
        headers: { [IDEMPOTENCY_KEY_HEADER]: submission.key },
        skipErrorHandling: true,
        onAuthenticatedSend: () => {
          sent = true;
        },
      });
      if (!scope.isCurrent()) return;
      const task = requireProductionTask(data, submission.taskId);
      clearFailure();
      return task;
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (!canShowRequestError(error)) return;

      if (error.code === 'NUMBER_ALREADY_USED') {
        clearFailure();
        failure.value = { kind: 'rejected', code: error.code, message: error.message };
      } else if (error.code === 'CONCURRENT_MODIFICATION') {
        failure.value = { kind: 'conflict', message: '任务已有更新。请刷新记录并核对当前内容。' };
        retryable.value = false;
      } else if (
        error.code === 'IDEMPOTENCY_CONFLICT' ||
        error.code === 'IDEMPOTENCY_RESULT_CORRUPT'
      ) {
        failure.value = { kind: 'blocked', message: '暂时无法确认办理结果，请核对任务当前记录。' };
        retryable.value = false;
      } else if (retrying || (sent && (error.isIndeterminate || error.status === 408))) {
        retryable.value = true;
        failure.value = {
          kind: 'unconfirmed',
          message: '办理结果待确认。可重试原请求，也可核对任务记录。',
        };
        if (!retrying && scope.isActive())
          ElMessage.warning({ message: failure.value.message, grouping: true });
      } else {
        failure.value = {
          kind: 'rejected',
          code: error.code,
          message: error.status === 403 ? '当前账号没有办理此任务操作的权限。' : error.message,
        };
        retryable.value = false;
      }
    } finally {
      submitting.value = false;
    }
  }

  return { submitting, failure, retryable, submit, retry, clearFailure };
}
