import { BusinessRuleError } from '../business-rule-error.js';

export function readIdempotencyKey(value: string | string[] | undefined): string {
  const key = typeof value === 'string' ? value.trim() : '';
  if (key.length === 0 || key.length > 150) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '请提供 1 至 150 个字符的 Idempotency-Key。',
    );
  }
  return key;
}
