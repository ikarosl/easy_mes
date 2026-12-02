import { supplierPermissions } from '../../procurement/public.js';
import { workOrderPermissions } from '../../production/public.js';
import {
  type IdentityRolePermissionCatalogEntry,
  identityRolePermissions,
} from '../domain/identity-role.js';
import { identityPermissions } from '../domain/identity.js';

export const identityRolePermissionCatalog: readonly IdentityRolePermissionCatalogEntry[] = [
  {
    parentGroup: '系统管理',
    group: '用户管理',
    name: '查看用户',
    code: identityPermissions.viewUsers,
  },
  {
    parentGroup: '系统管理',
    group: '用户管理',
    name: '新增用户',
    code: identityPermissions.createUser,
  },
  {
    parentGroup: '系统管理',
    group: '用户管理',
    name: '编辑用户',
    code: identityPermissions.updateUser,
  },
  {
    parentGroup: '系统管理',
    group: '用户管理',
    name: '启用用户',
    code: identityPermissions.enableUser,
  },
  {
    parentGroup: '系统管理',
    group: '用户管理',
    name: '停用用户',
    code: identityPermissions.disableUser,
  },
  {
    parentGroup: '系统管理',
    group: '用户管理',
    name: '重置密码',
    code: identityPermissions.resetPassword,
  },
  {
    parentGroup: '系统管理',
    group: '用户管理',
    name: '分配角色',
    code: identityPermissions.assignRoles,
  },
  {
    parentGroup: '系统管理',
    group: '角色管理',
    name: '查看角色',
    code: identityRolePermissions.view,
  },
  {
    parentGroup: '系统管理',
    group: '角色管理',
    name: '新增角色',
    code: identityRolePermissions.create,
  },
  {
    parentGroup: '系统管理',
    group: '角色管理',
    name: '编辑角色',
    code: identityRolePermissions.update,
  },
  {
    parentGroup: '系统管理',
    group: '角色管理',
    name: '删除角色',
    code: identityRolePermissions.delete,
  },
  {
    parentGroup: '系统管理',
    group: '角色管理',
    name: '分配权限',
    code: identityRolePermissions.assignPermissions,
  },
  { group: '供应商管理', name: '查看供应商', code: supplierPermissions.view },
  { group: '供应商管理', name: '新增供应商', code: supplierPermissions.create },
  { group: '供应商管理', name: '修改供应商名称', code: supplierPermissions.update },
  { parentGroup: '生产管理', group: '工单管理', name: '查看工单', code: workOrderPermissions.view },
  {
    parentGroup: '生产管理',
    group: '工单管理',
    name: '新增工单',
    code: workOrderPermissions.create,
  },
  {
    parentGroup: '生产管理',
    group: '工单管理',
    name: '编辑工单',
    code: workOrderPermissions.update,
  },
  {
    parentGroup: '生产管理',
    group: '工单管理',
    name: '办理工单状态',
    code: workOrderPermissions.transition,
  },
];

export const declaredIdentityRolePermissionCodes: ReadonlySet<string> = new Set(
  identityRolePermissionCatalog.map(({ code }) => code),
);
