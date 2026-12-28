import type {
  TaskStatus,
  ReportType,
  dashboardAbnormalityGroups,
  dashboardOutputGroups,
  dashboardOptionKinds,
} from '@mes/contracts/production';
import type {
  WorkOrderPage,
  WorkOrderPagination,
} from '../../application/ports/work-order.repository.js';

export type OptionKind = (typeof dashboardOptionKinds)[number];
export interface DashboardRange {
  startDate: string;
  endDate: string;
}
export interface DashboardFilter extends Partial<WorkOrderPagination> {
  visibility?: import('../../tasks/domain/task-access.js').TaskVisibility;
  workOrderId?: string;
  taskId?: string;
  productId?: string;
  keyword?: string;
  status?: TaskStatus;
}
export interface OptionQuery extends DashboardFilter {
  search?: string;
}
export type ScheduleQuery = DashboardFilter & DashboardRange;
export type OutputQuery = ScheduleQuery & { groupBy: (typeof dashboardOutputGroups)[number] };
export type AbnormalityQuery = ScheduleQuery & {
  groupBy: (typeof dashboardAbnormalityGroups)[number];
};
export type AbnormalityDetailsQuery = AbnormalityQuery & { groupKey: string };
export const dashboardCardStages = ['pending', 'transfer', 'output'] as const;
export type DashboardCardStage = (typeof dashboardCardStages)[number];
interface StepQuery extends Partial<WorkOrderPagination> {
  stepId: string;
}
export interface CardQuery extends StepQuery {
  stage?: DashboardCardStage;
}
export type StepDetailsQuery = StepQuery & DashboardRange;

export interface DashboardOption {
  id: string;
  label: string;
}

export interface DashboardScheduleItem {
  workOrderId: string | null;
  workOrderNo: string | null;
  workOrderPlanStartDate: string | null;
  workOrderPlanEndDate: string | null;
  productName: string;
  unit: string;
  taskId: string | null;
  taskNo: string | null;
  status: TaskStatus | null;
  plannedQuantity: number;
  planStartDate: string | null;
  planEndDate: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface DashboardScheduleRow extends DashboardScheduleItem {
  outputQuantity: number | null;
}

export interface DashboardStep {
  id: string;
  name: string;
  order: number;
  required: boolean;
  quantity: number;
  cardCount: number;
  pendingCount: number;
  transferCount: number;
  outputCount: number;
  reportedQuantity: number;
  abnormalityCount: number;
}

export interface DashboardFlow {
  task: { taskNo: string; plannedQuantity: number; unit: string };
  routeCode: string | null;
  asOf: string;
  steps: DashboardStep[];
  unusedQuantity: number;
  inProgressQuantity: number;
  outputQuantity: number;
}

export interface DashboardCard {
  stage: DashboardCardStage;
  id: string;
  cardNo: string;
  quantity: number;
  arrivedAt: string;
  completedAt: string | null;
  personnelName: string;
  abnormalityCount: number;
}

export interface DashboardStepReport {
  id: string;
  cardId: string | null;
  cardNo: string | null;
  reportType: ReportType;
  operatorName: string | null;
  inputQuantity: number;
  scrapQuantity: number;
  reportedQuantity: number;
  completedAt: string;
}

export type DashboardStepAbnormality = Pick<
  DashboardAbnormalityDetail,
  'id' | 'cardId' | 'cardNo' | 'description' | 'createdAt'
>;

export interface DashboardOutputItem {
  key: string;
  label: string;
  productCode: string;
  productName: string;
  unit: string;
  plannedQuantity: number | null;
  outputQuantity: number;
}

export interface DashboardAbnormalityItem {
  key: string;
  label: string;
  count: number;
}

export interface DashboardAbnormalityDetail {
  id: string;
  cardId: string;
  cardNo: string;
  taskId: string;
  taskNo: string;
  description: string;
  stepName: string | null;
  createdAt: string;
}

export abstract class DashboardQueries {
  abstract options(kind: OptionKind, query: OptionQuery): Promise<WorkOrderPage<DashboardOption>>;
  abstract schedule(query: ScheduleQuery): Promise<WorkOrderPage<DashboardScheduleRow>>;
  abstract output(query: OutputQuery): Promise<WorkOrderPage<DashboardOutputItem>>;
  abstract flow(taskId: string, query: DashboardRange): Promise<DashboardFlow>;
  abstract cards(taskId: string, query: CardQuery): Promise<WorkOrderPage<DashboardCard>>;
  abstract stepReports(
    taskId: string,
    query: StepDetailsQuery,
  ): Promise<WorkOrderPage<DashboardStepReport>>;
  abstract stepAbnormalities(
    taskId: string,
    query: StepDetailsQuery,
  ): Promise<WorkOrderPage<DashboardStepAbnormality>>;
  abstract abnormalities(
    query: AbnormalityQuery,
  ): Promise<WorkOrderPage<DashboardAbnormalityItem> & { abnormalityCount: number }>;
  abstract abnormalityDetails(
    query: AbnormalityDetailsQuery,
  ): Promise<WorkOrderPage<DashboardAbnormalityDetail>>;
}
