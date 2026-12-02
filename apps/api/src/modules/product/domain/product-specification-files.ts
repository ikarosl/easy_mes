import { SPECIFICATION_FILE_MAX_COUNT, permissionMatches } from '@mes/utils';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import { technicalFilePermissions } from './product.js';

export function isSpecificationFileIds(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= SPECIFICATION_FILE_MAX_COUNT &&
    [...value].every(isDatabaseId) &&
    new Set(value).size === value.length
  );
}

export function sortSpecificationFileIds(ids: string[]): string[] {
  return [...ids].sort((left, right) => left.length - right.length || left.localeCompare(right));
}

export function normalizeSpecificationFileIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!isSpecificationFileIds(value)) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `规格书最多可关联 ${SPECIFICATION_FILE_MAX_COUNT} 份，文件 ID 必须有效且不能重复`,
    );
  }
  return sortSpecificationFileIds(value);
}

export function sameSpecificationFileIds(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

export function requireSpecificationFilePermission(permissions: readonly string[]): void {
  if (!permissionMatches(permissions, technicalFilePermissions.attach)) {
    throw new BusinessRuleError('forbidden', 'FORBIDDEN', '无权更改关联的规格书');
  }
}
