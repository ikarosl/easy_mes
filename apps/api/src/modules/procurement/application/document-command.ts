import { randomUUID } from 'node:crypto';
import { withTransaction } from '@mes/database';
import type { PoolConnection } from 'mysql2/promise';
import { executeIdempotently } from '../../../common/idempotency/mysql-idempotency.js';
import { readIdempotencyKey } from '../../../common/idempotency/idempotency-key.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type { ApiRequest } from '../../../common/http/request-context.middleware.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';

export function invalidDocument(message: string): never {
  throw new BusinessRuleError('invalid-input', 'INVALID_DOCUMENT', message);
}
export function requireVersion(actual: number, expected: number) {
  if (actual !== expected)
    throw new BusinessRuleError(
      'conflict',
      'CONCURRENT_MODIFICATION',
      '单据已变化，请刷新后核对再办理',
    );
}

export function documentCommand(
  scope: string,
  actorId: string,
  request: Pick<ApiRequest, 'headersDistinct' | 'requestId'>,
  input: object,
  work: (db: PoolConnection) => Promise<string>,
) {
  return runDocumentCommand(
    scope,
    actorId,
    request,
    input,
    async (db) => ({ id: await work(db) }),
    (value) => {
      if (
        typeof value !== 'object' ||
        value === null ||
        !('id' in value) ||
        !isDatabaseId(value.id)
      )
        throw new Error('无效的单据回执');
      return { id: value.id };
    },
  );
}

export function runDocumentCommand<T>(
  scope: string,
  actorId: string,
  request: Pick<ApiRequest, 'headersDistinct' | 'requestId'>,
  input: object,
  work: (db: PoolConnection) => Promise<T>,
  decodeResult: (value: unknown) => T,
) {
  const keys = request.headersDistinct['idempotency-key'];
  return executeIdempotently(
    {
      scope: scope + '.v1',
      actorId,
      input: JSON.parse(JSON.stringify(input)),
      key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
      requestId: request.requestId ?? randomUUID(),
      decodeResult,
    },
    () => withTransaction(work),
  );
}
