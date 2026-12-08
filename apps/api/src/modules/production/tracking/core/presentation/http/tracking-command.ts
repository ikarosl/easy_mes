import { applyDecorators } from '@nestjs/common';
import {
  ApiHeader,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { ApiRequest } from '../../../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../../../common/idempotency/idempotency-key.js';
import { ApiErrorDto } from '../../../../../../presentation/http/api-error.dto.js';
import { workOrderPageDefaults } from '../../../../application/work-order.service.js';
import type { TrackingCommandContext } from '../../application/tracking.repository.js';

export function ApiTrackingWrite() {
  return applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', minLength: 1, maxLength: 150 },
      description:
        '同一登录账号至少 12 小时内可用原标识、原路径和原请求内容重试，返回首次成功结果。',
    }),
    ApiNotFoundResponse({ type: ApiErrorDto }),
    ApiConflictResponse({ type: ApiErrorDto }),
    ApiServiceUnavailableResponse({ type: ApiErrorDto }),
  );
}

export function commandContext(actorId: string, request: ApiRequest): TrackingCommandContext {
  return {
    actorId,
    key: readIdempotencyKey(
      request.headersDistinct['idempotency-key']?.length === 1
        ? request.headersDistinct['idempotency-key'][0]
        : undefined,
    ),
    requestId: request.requestId ?? randomUUID(),
  };
}

export function pagination(query: { page?: number; pageSize?: number }) {
  return {
    page: query.page ?? workOrderPageDefaults.page,
    pageSize: query.pageSize ?? workOrderPageDefaults.pageSize,
  };
}
