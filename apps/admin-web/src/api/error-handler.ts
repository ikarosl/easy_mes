import { canRetryRequest } from '@mes/request';
import { ElMessage } from 'element-plus';
import { h, shallowReactive } from 'vue';
import type { ApiRequestError } from './http';

const handledErrors = new WeakSet<ApiRequestError>();
const visibleErrors = new Map<string, { requestId?: string; count: number }>();
const silentErrorCodes = new Set([
  'ERR_CANCELED',
  'AUTH_OPERATION_PENDING',
  'SESSION_CHANGED',
  'SESSION_REVOKED',
]);

function errorMessage(error: ApiRequestError, method: string | undefined): string {
  const { code, status } = error;
  if (code === 'SESSION_REFRESH_UNAVAILABLE') return error.message;
  if (status === 401) return '无法验证登录状态，请稍后重试或重新登录。';
  if (status === 403) return '当前账号没有执行此操作的权限。';
  if (code === 'IDEMPOTENCY_CONFLICT') return '本次提交内容与原提交不一致，请先核对原操作结果。';
  if (code === 'IDEMPOTENCY_RESULT_CORRUPT')
    return '暂时无法确认办理结果，请核对相关记录并联系管理员。';
  if (code === 'IDEMPOTENCY_STORAGE_RETRYABLE') return '提交服务暂时不可用，请稍后重试原请求。';

  if (!canRetryRequest(method) && (error.isIndeterminate || status === 408))
    return '办理结果待确认，请先核对相关记录。';
  if (status === 408 || code === 'ECONNABORTED' || code === 'ETIMEDOUT')
    return '请求超时，请稍后重试。';
  if (status >= 500) return '服务暂时不可用，请稍后重试。';
  return error.message;
}

export function showFinalRequestError(error: ApiRequestError, method: string | undefined): void {
  if (handledErrors.has(error) || (error.code && silentErrorCodes.has(error.code))) return;
  handledErrors.add(error);

  const message = errorMessage(error, method);
  const visible = visibleErrors.get(message);
  if (visible) {
    visible.requestId ??= error.requestId;
    visible.count += 1;
    return;
  }
  const notice = shallowReactive({ requestId: error.requestId, count: 1 });
  visibleErrors.set(message, notice);
  ElMessage.error({
    message: () =>
      h('span', [
        message,
        notice.requestId ? `（请求编号 ${notice.requestId}）` : '',
        notice.count > 1 ? `（另有 ${notice.count - 1} 条相同错误）` : '',
      ]),
    onClose: () => visibleErrors.delete(message),
  });
}
