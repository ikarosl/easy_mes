import type { IdentityUserListItemDto } from '../../api/generated/api.schemas';

export type UserRow = IdentityUserListItemDto;
export type UserRole = UserRow['roles'][number];

export interface UserFields {
  username: string;
  password: string;
  displayName: string;
  roleIds: string[];
  enabled: boolean;
}

export type UserDialogEvents = {
  cancel: [];
  confirm: [];
};

export type UserFieldErrors = Partial<Record<keyof UserFields, string>>;

export const userStatusLabels = { enabled: '启用', disabled: '停用' } as const;
export const passwordLengthError = '新密码须为 6 至 128 个有效字符。';

export function hasValidText(value: string, min: number, max: number): boolean {
  const length = Array.from(value).length;
  return length >= min && length <= max && !/[\uD800-\uDFFF]/u.test(value);
}

export function formatLastLogin(value: UserRow['lastLoginAt']): string {
  const timestamp = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(timestamp)) return '-';
  const beijingTime = new Date(timestamp + 8 * 60 * 60 * 1000);
  return beijingTime.toISOString().slice(0, 19).replace('T', ' ');
}
