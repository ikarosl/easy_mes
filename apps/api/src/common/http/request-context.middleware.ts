import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface ApiRequest extends IncomingMessage {
  originalUrl?: string;
  requestId?: string;
  actorId?: string;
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
      logger.log({
        requestId,
        method: request.method,
        status: response.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      });
    } catch {
      // 日志故障不影响请求处理。
    }
  });

  next();
}
