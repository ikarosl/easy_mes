import { ApiRequestError, getRequestError } from '../../api/http';
import { rejectPagePermission } from '../../router';

export const incomingInspectionRoute = 'quality-inbound-inspections';

export function inspectionReadError(cause: unknown, fallback: string): string {
  const error = getRequestError(cause);
  if (error.status === 403) rejectPagePermission(incomingInspectionRoute);
  const message = error.status === 0 || error.status >= 500 ? fallback : error.message;
  return error.requestId ? `${message}（请求编号 ${error.requestId}）` : message;
}

export function requireInspectionResponse(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ApiRequestError(message, { isIndeterminate: true });
}
