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

export function requestContextMiddleware(
  request: ApiRequest,
  response: ServerResponse,
  next: () => void,
): void {
  const requestId = randomUUID();
  const startedAt = performance.now();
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
        errorCode: request.errorCode,
        ...request.diagnostic,
      };
      if (response.statusCode >= 500) logger.error(entry);
      else logger.log(entry);
    } catch {
      // 日志故障不影响请求处理。
    }
  });

  next();
}
