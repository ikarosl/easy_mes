import { DatabaseError } from '@mes/database';

const readField = (error: unknown, field: string): unknown =>
  error && typeof error === 'object' ? Reflect.get(error, field) : undefined;

// 只记录调用位置，跳过异常消息、SQL 和驱动返回的原始内容。
export function stackLocations(stack: unknown): string[] | undefined {
  if (typeof stack !== 'string') return undefined;
  return stack
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => /^\s*at\s/.test(line))
    .map((line) => line.match(/[\\/]([\w.-]+\.[cm]?[jt]s:\d+:\d+)\)?$/)?.[1])
    .filter((location): location is string => !!location)
    .slice(0, 12);
}

export function exceptionDiagnostic(exception: unknown) {
  const cause = readField(exception, 'cause');
  const field = (key: string) => readField(cause, key) ?? readField(exception, key);
  return {
    exceptionType: exception instanceof Error ? exception.constructor.name : typeof exception,
    causeType: cause instanceof Error ? cause.constructor.name : undefined,
    stage: exception instanceof DatabaseError ? databaseStage(exception.message) : undefined,
    code: safeErrorCode(field('code')),
    errno: safeErrno(field('errno')),
    sqlState: safeSqlState(field('sqlState')),
    stack: stackLocations(readField(exception, 'stack')),
    causeStack: stackLocations(readField(cause, 'stack')),
  };
}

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
