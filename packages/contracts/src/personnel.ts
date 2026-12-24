import { defaultKeywordLimit } from './text.js';

export const personnelTextLimit = { code: 64, name: 64, keyword: defaultKeywordLimit } as const;
export const recentPersonnelLimit = 5;

export const personnelCategories = ['leader', 'operator'] as const;
export type PersonnelCategory = (typeof personnelCategories)[number];
export const personnelCategoryLabels = { leader: '组长', operator: '操作员' } as const;

export const personnelStatuses = ['active', 'inactive'] as const;
export type PersonnelStatus = (typeof personnelStatuses)[number];
export const personnelStatusLabels = { active: '启用', inactive: '停用' } as const;
export const personnelPermissions = {
  view: 'identity:personnel:view',
  manage: 'identity:personnel:manage',
} as const;
