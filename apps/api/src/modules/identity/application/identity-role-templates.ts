import { inventoryPermissions, shipmentPermissions } from '@mes/contracts/inventory';
import {
  productionOutputPermissions,
  taskPermissions,
  trackingPermissions,
  workbenchPermissions,
} from '@mes/contracts/production';
import {
  materialPermissions,
  processRoutePermissions,
  processStepPermissions,
  productCategoryPermissions,
  productPermissions,
  technicalFilePermissions,
} from '../../product/public-permissions.js';
import { declaredIdentityRolePermissionCodes } from './identity-role-permission-catalog.js';

export interface IdentityRoleTemplate {
  name: string;
  code: string;
  description: string;
  permissionCodes: string[];
}

// 逐项列出，权限目录新增操作时不自动扩大模板的授权范围。
const technical = [
  taskPermissions.view,
  taskPermissions.prepare,
  productCategoryPermissions.view,
  productCategoryPermissions.create,
  productCategoryPermissions.update,
  productCategoryPermissions.changeStatus,
  productPermissions.view,
  productPermissions.create,
  productPermissions.update,
  productPermissions.changeStatus,
  materialPermissions.view,
  materialPermissions.create,
  materialPermissions.update,
  materialPermissions.changeStatus,
  processStepPermissions.view,
  processStepPermissions.create,
  processStepPermissions.update,
  processStepPermissions.changeStatus,
  processStepPermissions.uploadSop,
  processRoutePermissions.view,
  processRoutePermissions.create,
  processRoutePermissions.update,
  processRoutePermissions.manageSteps,
  processRoutePermissions.changeStatus,
  technicalFilePermissions.view,
  technicalFilePermissions.upload,
  technicalFilePermissions.download,
  technicalFilePermissions.attach,
];

const teamLeader = [
  taskPermissions.view,
  trackingPermissions.view,
  trackingPermissions.manage,
  workbenchPermissions.view,
  workbenchPermissions.operate,
];

const shipmentRecords = [
  shipmentPermissions.view,
  shipmentPermissions.create,
  shipmentPermissions.update,
];

export const identityRoleTemplates: readonly IdentityRoleTemplate[] = [
  {
    name: '市场',
    code: 'marketing',
    description: '查看全部任务，创建任务、编辑市场资料、取消草稿，登记和编辑发货记录。',
    permissionCodes: [taskPermissions.view, taskPermissions.create, ...shipmentRecords],
  },
  {
    name: '技术主管',
    code: 'technical_supervisor',
    description: '维护产品资料，分派技术负责人，办理全部任务的技术准备、下达和工序调整。',
    permissionCodes: [...technical, taskPermissions.assign],
  },
  {
    name: '技术人员',
    code: 'technician',
    description: '维护产品资料，办理本人任务的技术准备、下达和工序调整。',
    permissionCodes: technical,
  },
  {
    name: '生产主管',
    code: 'production_supervisor',
    description:
      '拥有生产组长的全部权限，另可管理任务状态、办理任务用料、登记和撤销产出、查看成品库存、登记和编辑发货记录，可通过接口更改工单归属。',
    permissionCodes: [
      ...teamLeader,
      taskPermissions.update,
      taskPermissions.transition,
      productionOutputPermissions.confirm,
      productionOutputPermissions.revoke,
      inventoryPermissions.viewFinishedProduct,
      ...shipmentRecords,
    ],
  },
  {
    name: '生产组长',
    code: 'production_team_leader',
    description: '查看已下达过的任务，建卡、绑码、报工和辅助报工，也可作废误建卡及更正报废。',
    permissionCodes: teamLeader,
  },
];

for (const template of identityRoleTemplates) {
  if (template.permissionCodes.some((code) => !declaredIdentityRolePermissionCodes.has(code))) {
    throw new Error(`角色模板“${template.name}”使用了权限目录外的权限，请检查配置。`);
  }
}
