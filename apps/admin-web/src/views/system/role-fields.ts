import { formatBeijingDateTime } from '@mes/utils';
import type { IdentityRoleListItemDto } from '../../api/generated/api.schemas';

export { userStatusLabels as roleStatusLabels } from './user-fields';

export type RoleRow = IdentityRoleListItemDto;

export interface RoleFields {
  name: string;
  code: string;
  description: string;
  enabled: boolean;
}

export type RoleFieldErrors = Partial<Record<'name' | 'code' | 'description', string>>;

export function roleFieldsOf(role?: RoleRow): RoleFields {
  return {
    name: role?.name ?? '',
    code: role?.code ?? '',
    description: role?.description ?? '',
    enabled: role?.status !== 'disabled',
  };
}

export function formatRoleUpdatedAt(value: RoleRow['updatedAt']): string {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? formatBeijingDateTime(timestamp) : '-';
}
