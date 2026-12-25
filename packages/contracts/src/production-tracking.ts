export const reportTypes = ['tracking', 'auxiliary'] as const;
export const trackingReportCorrectionHours = 48;
export type ReportType = (typeof reportTypes)[number];
export const reportTypeLabels = {
  tracking: '追踪卡报工',
  auxiliary: '辅助报工',
} as const satisfies Record<ReportType, string>;

export const trackingPermissions = {
  view: 'production:tracking:view',
  manage: 'production:tracking:manage',
} as const;
export const workbenchPermissions = {
  view: 'production:workbench:view',
  operate: 'production:workbench:operate',
} as const;
export const trackingCardStatuses = [
  'unused',
  'in_progress',
  'completed',
  'scrapped',
  'voided',
] as const;
export type TrackingCardStatus = (typeof trackingCardStatuses)[number];
export const trackingCardStatusLabels = {
  unused: '未使用',
  in_progress: '流转中',
  completed: '已完成',
  scrapped: '整盘报废',
  voided: '已作废',
} as const satisfies Record<TrackingCardStatus, string>;
export const trackingItemMarkStatuses = ['active', 'scrapped', 'cancelled'] as const;
export const trackingMarkAuditActions = {
  bind: 'production.tracking.item_mark.bind',
  correct: 'production.tracking.item_mark.correct',
  cancel: 'production.tracking.item_mark.cancel',
} as const;
export const trackingScrapCorrectionAuditAction = 'production.tracking.abnormality.correct_scrap';
export const trackingCardNumberMaxLength = 150;
export const trackingCardBatchLimit = 100;
export const trackingItemMarkCodeMaxLength = 32;
export const trackingItemMarkAvailabilityBatchSize = 200;
export const trackingAbnormalityLabelLimit = 20;
export const trackingAbnormalityLabelMaxLength = 50;
export const trackingResolutions = ['repair', 'scrap'] as const;
export type TrackingResolution = (typeof trackingResolutions)[number];
export const trackingResolutionLabels = { repair: '返修', scrap: '报废' } as const;
export const quantityChangeScenarios = [
  'quantity_adjustment',
  'scrap',
  'scrap_correction',
] as const;
export const quantityChangeScenarioLabels = {
  quantity_adjustment: '人工调量',
  scrap: '报废扣量',
  scrap_correction: '更正报废',
} as const;
export const bakingTrayRemarkMaxLength = 200;
export const maxBakingTrayBatchSize = 1_000;
