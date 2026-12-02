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

export function requireSpecificationFilePermission(permissions: readonly string[]): void {
  if (!permissionMatches(permissions, technicalFilePermissions.attach)) {
    throw new BusinessRuleError('forbidden', 'FORBIDDEN', '无权更改成品关联的规格书');
  }
}
