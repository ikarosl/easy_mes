import { withSqlMetrics } from '@mes/database';
import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { IdentityPrincipal } from '../../modules/identity/public.js';
import type { exceptionDiagnostic } from '../exception-diagnostic.js';

export interface ApiRequest extends IncomingMessage {
  originalUrl?: string;
  route?: { path?: string };
  errorCode?: string;
  diagnostic?: ReturnType<typeof exceptionDiagnostic>;
  requestId?: string;
  principal?: IdentityPrincipal;
}

const logger = new Logger('HttpRequest');

function responseBytes(request: ApiRequest, response: ServerResponse): number | null {
  if (request.method === 'HEAD' || [204, 205, 304].includes(response.statusCode)) return 0;
  const length = Number(response.getHeader('content-length'));
  return Number.isSafeInteger(length) && length >= 0 ? length : null;
}

export function requestContextMiddleware(
  request: ApiRequest,
  response: ServerResponse,
  next: () => void,
): void {
  const requestId = randomUUID();
  const startedAt = performance.now();
  const metrics =
    process.env.NODE_ENV === 'development' ? { sqlCount: 0, sqlDurationMs: 0 } : undefined;
  request.requestId = requestId;
  response.setHeader('x-request-id', requestId);

  response.once('finish', () => {
    try {
      const entry = {
        requestId,
        method: request.method,
        // 路由模板不包含查询参数和实际路径中的业务数据。
        path: request.route?.path,
        status: response.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
        ...(metrics && {
          sqlCount: metrics.sqlCount,
          sqlDurationMs: Math.round(metrics.sqlDurationMs * 100) / 100,
          responseBytes: responseBytes(request, response),
        }),
        errorCode: request.errorCode,
        ...request.diagnostic,
      };
      if (response.statusCode >= 500) logger.error(entry);
      else logger.log(entry);
    } catch {
      // 日志故障不影响请求处理。
    }
  });

  if (metrics) withSqlMetrics(metrics, next);
  else next();
}
