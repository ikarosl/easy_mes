import { DatabaseError } from '@mes/database';
import { toBeijingISOString } from '@mes/utils';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { BusinessRuleError, type BusinessErrorKind } from '../../common/business-rule-error.js';
import type { ApiRequest } from '../../common/http/request-context.middleware.js';
import { IdempotencyStorageError } from '../../common/idempotency/idempotency-storage-error.js';
import type { ApiErrorDto } from './api-error.dto.js';

const businessStatus: Record<BusinessErrorKind, HttpStatus> = {
  'invalid-input': HttpStatus.BAD_REQUEST,
  unauthorized: HttpStatus.UNAUTHORIZED,
  forbidden: HttpStatus.FORBIDDEN,
  'not-found': HttpStatus.NOT_FOUND,
  conflict: HttpStatus.CONFLICT,
  'payload-too-large': HttpStatus.PAYLOAD_TOO_LARGE,
  'unsupported-media-type': HttpStatus.UNSUPPORTED_MEDIA_TYPE,
  'bad-gateway': HttpStatus.BAD_GATEWAY,
};

const httpErrors: Record<number, { code: string; message: string }> = {
  [HttpStatus.BAD_REQUEST]: { code: 'VALIDATION_ERROR', message: '请求参数不符合要求' },
  [HttpStatus.UNAUTHORIZED]: { code: 'UNAUTHORIZED', message: '访问凭据缺失或已失效' },
  [HttpStatus.FORBIDDEN]: { code: 'FORBIDDEN', message: '无权执行此操作' },
  [HttpStatus.NOT_FOUND]: { code: 'NOT_FOUND', message: '请求的资源不存在' },
  [HttpStatus.PAYLOAD_TOO_LARGE]: { code: 'PAYLOAD_TOO_LARGE', message: '请求内容过大' },
  [HttpStatus.INTERNAL_SERVER_ERROR]: {
    code: 'INTERNAL_SERVER_ERROR',
    message: '服务器内部错误，请稍后重试',
  },
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<ApiRequest>();
    const response = context.getResponse<ServerResponse>();
    const { status, code, message } = describeError(exception);
    const requestId = request.requestId ?? randomUUID();
    if (status === 500 && exception instanceof Error) {
      const source = exception instanceof DatabaseError ? exception.cause : exception;
      const databaseCode = safeErrorCode(readField(source, 'code'));
      const errno = safeErrno(readField(source, 'errno'));
      const sqlState = safeSqlState(readField(source, 'sqlState'));
      if (exception instanceof DatabaseError || exception instanceof IdempotencyStorageError || sqlState) {
        try {
          this.logger.error({
            requestId,
            stage: databaseStage(exception.message),
            code: databaseCode ?? code,
            errno,
            sqlState,
          });
        } catch {
          // 即使日志不可用，客户端也应收到原错误响应。
        }
      }
    }
    const body: ApiErrorDto = {
      status,
      code,
      message,
      requestId,
      timestamp: toBeijingISOString(Date.now()),
      path: (request.originalUrl ?? request.url ?? '/').split('?', 1)[0],
    };

    response.setHeader('x-request-id', requestId);
    if (status === HttpStatus.UNAUTHORIZED) response.setHeader('www-authenticate', 'Bearer');
    this.adapterHost.httpAdapter.reply(response, body, status);
  }
}

function describeError(exception: unknown): Pick<ApiErrorDto, 'status' | 'code' | 'message'> {
  if (exception instanceof BusinessRuleError) {
    return { status: businessStatus[exception.kind], code: exception.code, message: exception.message };
  }
  if (exception instanceof IdempotencyStorageError) {
    return {
      status: exception.kind === 'retryable' ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.INTERNAL_SERVER_ERROR,
      code: exception.kind === 'retryable' ? 'IDEMPOTENCY_STORAGE_RETRYABLE' : 'IDEMPOTENCY_RESULT_CORRUPT',
      message: exception.message,
    };
  }

  let status = HttpStatus.INTERNAL_SERVER_ERROR;
  if (exception instanceof HttpException) {
    status = exception.getStatus();
  } else if (typeof exception === 'object'
    && exception !== null
    && 'type' in exception
    && exception.type === 'entity.too.large') {
    status = HttpStatus.PAYLOAD_TOO_LARGE;
  }

  return {
    status,
    ...(httpErrors[status] ?? { code: HttpStatus[status] ?? 'HTTP_ERROR', message: '请求失败' }),
  };
}

const readField = (error: unknown, field: string): unknown =>
  error && typeof error === 'object' ? Reflect.get(error, field) : undefined;

const safeErrorCode = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(value) ? value : undefined;

const safeErrno = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) ? value : undefined;

const safeSqlState = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[0-9A-Z]{5}$/.test(value) ? value : undefined;

const databaseStage = (message: string): string | undefined =>
  ({
    获取数据库连接失败: 'acquire-connection',
    开启数据库事务失败: 'begin-transaction',
    数据库查询失败: 'query',
    提交数据库事务失败: 'commit',
  })[message];
