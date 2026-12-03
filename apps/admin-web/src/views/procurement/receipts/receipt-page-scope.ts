import { receiptPermissions } from '@mes/contracts/procurement';
import { onActivated, onDeactivated, onScopeDispose, ref } from 'vue';
import { getRequestError } from '../../../api/http';
import type { SubmissionScope } from '../../../composables/requests/use-idempotent-submission';
import { rejectPagePermission } from '../../../router';
import { useAuthStore } from '../../../stores/auth';

export const receiptRouteName = 'procurement-receipts';

export interface ReceiptPageScope extends SubmissionScope {
  readError: (cause: unknown, message: string) => string;
}

export function useReceiptPageScope(): ReceiptPageScope {
  const auth = useAuthStore();
  const generation = auth.sessionGeneration;
  const active = ref(true);
  let disposed = false;
  onActivated(() => (active.value = true));
  onDeactivated(() => (active.value = false));
  onScopeDispose(() => (disposed = true));

  return {
    isCurrent: () =>
      !disposed &&
      auth.sessionGeneration === generation &&
      auth.hasPermission(receiptPermissions.view),
    isActive: () => active.value,
    readError(cause, message) {
      const error = getRequestError(cause);
      if (error.status === 403) rejectPagePermission(receiptRouteName);
      if (error.code === 'SESSION_CHANGED' || error.status === 403) return '';
      return error.requestId ? `${message}（请求编号 ${error.requestId}）` : message;
    },
  };
}
