import {
  batchPricingPermissions,
  productionIssuePermissions,
  productionReturnPermissions,
} from '@mes/contracts/inventory';
import { taskPermissions, trackingPermissions } from '@mes/contracts/production';

export const costingPermissions = [
  taskPermissions.view,
  productionIssuePermissions.view,
  productionReturnPermissions.view,
  batchPricingPermissions.view,
] as const;

export const summaryPermissions = [trackingPermissions.view, costingPermissions] as const;
