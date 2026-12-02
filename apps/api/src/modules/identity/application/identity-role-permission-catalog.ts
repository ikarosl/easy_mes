import { attachmentPermissions } from '../../attachment/public-permissions.js';
import { supplierPermissions } from '../../procurement/public.js';
import {
  materialPermissions,
  materialVariantPermissions,
  processStepPermissions,
  productCategoryPermissions,
  productPermissions,
  technicalFilePermissions,
} from '../../product/public-permissions.js';
import { workOrderPermissions } from '../../production/public-permissions.js';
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
  {
    parentGroup: '系统管理',
    group: '附件管理',
    name: '查看附件和引用',
    code: attachmentPermissions.view,
  },
  {
    parentGroup: '系统管理',
    group: '附件管理',
    name: '下载附件',
    code: attachmentPermissions.download,
  },
  {
    parentGroup: '系统管理',
    group: '附件管理',
    name: '回收和清理附件',
    code: attachmentPermissions.manage,
  },
  { group: '供应商管理', name: '查看供应商', code: supplierPermissions.view },
  { group: '供应商管理', name: '新增供应商', code: supplierPermissions.create },
  { group: '供应商管理', name: '修改供应商名称', code: supplierPermissions.update },
  { parentGroup: '产品资料', group: '产品与物料', name: '查看成品', code: productPermissions.view },
  {
    parentGroup: '产品资料',
    group: '工序管理',
    name: '查看工序',
    code: processStepPermissions.view,
  },
  {
    parentGroup: '产品资料',
    group: '工序管理',
    name: '新增工序',
    code: processStepPermissions.create,
  },
  {
    parentGroup: '产品资料',
    group: '工序管理',
    name: '编辑工序',
    code: processStepPermissions.update,
  },
  {
    parentGroup: '产品资料',
    group: '工序管理',
    name: '启用和停用工序',
    code: processStepPermissions.changeStatus,
  },
  {
    parentGroup: '产品资料',
    group: '工序管理',
    name: '上传工序 SOP',
    code: processStepPermissions.uploadSop,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '查看物料',
    code: materialPermissions.view,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '新增物料',
    code: materialPermissions.create,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '编辑物料',
    code: materialPermissions.update,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '启用和停用物料',
    code: materialPermissions.changeStatus,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '新增物料版本',
    code: materialVariantPermissions.create,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '启用和停用物料版本',
    code: materialVariantPermissions.changeStatus,
  },
  {
    parentGroup: '产品资料',
    group: '技术文件',
    name: '查看文件目录',
    code: technicalFilePermissions.view,
  },
  {
    parentGroup: '产品资料',
    group: '技术文件',
    name: '上传文件',
    code: technicalFilePermissions.upload,
  },
  {
    parentGroup: '产品资料',
    group: '技术文件',
    name: '下载文件',
    code: technicalFilePermissions.download,
  },
  {
    parentGroup: '产品资料',
    group: '技术文件',
    name: '关联和移除文件',
    code: technicalFilePermissions.attach,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '新增成品',
    code: productPermissions.create,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '编辑成品',
    code: productPermissions.update,
  },
  {
    parentGroup: '产品资料',
    group: '产品与物料',
    name: '启用和停用成品',
    code: productPermissions.changeStatus,
  },
  {
    parentGroup: '产品资料',
    group: '分类配置',
    name: '查看分类',
    code: productCategoryPermissions.view,
  },
  {
    parentGroup: '产品资料',
    group: '分类配置',
    name: '新增分类',
    code: productCategoryPermissions.create,
  },
  {
    parentGroup: '产品资料',
    group: '分类配置',
    name: '编辑分类',
    code: productCategoryPermissions.update,
  },
  {
    parentGroup: '产品资料',
    group: '分类配置',
    name: '启用和停用分类',
    code: productCategoryPermissions.changeStatus,
  },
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
