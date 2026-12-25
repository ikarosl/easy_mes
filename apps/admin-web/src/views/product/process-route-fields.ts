import type {
  ProcessRouteListItemDto,
  ProcessRouteStepDto,
  ProcessStepOptionDto,
} from '../../api/generated/api.schemas';

export const routeStatusLabels = {
  draft: '草稿',
  enabled: '启用',
  disabled: '停用',
  archived: '已归档',
} satisfies Record<ProcessRouteListItemDto['status'], string>;

export const routeStatusTagTypes = {
  draft: 'warning',
  enabled: 'success',
  disabled: 'info',
  archived: 'info',
} as const;

export { processRouteMaxLength as routeTextLengths } from '@mes/contracts/product';
export const maxRouteSteps = 200;

// 同一道工序在不同任务中可能使用不同的装配图，暂时隐藏标准工序和通用路线的技术文件。
export const showProcessSop = false;

export function routeLabel(
  route: Pick<ProcessRouteListItemDto, 'routeName' | 'routeCode'>,
): string {
  return `工艺路线「${route.routeName}（${route.routeCode}）」`;
}

export interface RouteStepFields {
  key: string;
  processStepId: string | null;
  stepCode: string;
  stepName: string;
  sopFileId: string | null;
  sopFileName: string | null;
  sopFileVersionNo: string | null;
  status: ProcessRouteStepDto['status'];
  remark: string;
}

export function routeStepFields(step: ProcessRouteStepDto): RouteStepFields {
  return {
    key: step.id,
    processStepId: step.processStepId,
    stepCode: step.stepCode,
    stepName: step.stepName,
    sopFileId: step.sopFileId,
    sopFileName: step.sopFileName,
    sopFileVersionNo: step.sopFileVersionNo,
    status: step.status,
    remark: step.remark ?? '',
  };
}

export function processStepLabel(
  step: Pick<ProcessStepOptionDto, 'stepCode' | 'stepName'>,
): string {
  return `${step.stepCode} / ${step.stepName}`;
}
