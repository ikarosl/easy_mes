import type { ReportType, TrackingCardStatus, TrackingResolution } from '@mes/contracts/production';
import type {
  CorrectTrackingReportResult,
  CreateTrackingCardsResult,
  TrackingCard,
  TrackingCardDetail,
  TrackingReportCorrection,
  AuxiliaryCorrection,
  ProductionReport,
  ReportQuantities,
  StepReportSummary,
  TrackingScanResult,
  TrackingTaskOption,
  TrackingTaskScope,
  TrackingWorkbench,
  TrackingWorkbenchStatistics,
  VoidedTrackingCard,
} from '../domain/tracking.js';

export interface TrackingPagination {
  page: number;
  pageSize: number;
}

export interface TrackingPage<T> extends TrackingPagination {
  items: T[];
  total: number;
}

export interface TrackingCardFilter extends TrackingPagination {
  keyword?: string;
  taskId?: string;
  stepId?: string;
  status?: TrackingCardStatus;
  abnormalityResolution?: TrackingResolution;
}

export interface TrackingTaskFilter extends TrackingPagination {
  scope: TrackingTaskScope;
  keyword?: string;
}

export interface AuxiliaryReportInput extends ReportQuantities {
  taskId: string;
  processStepId: string;
  personnelId: string;
  operatorId: string;
}

export interface TaskStepReportInput extends Omit<AuxiliaryReportInput, 'processStepId'> {
  stepId: string;
}

export interface CorrectAuxiliaryReportInput extends Omit<
  AuxiliaryReportInput,
  'taskId' | 'processStepId'
> {
  stepId?: string;
  processStepId?: string;
  latestCorrectionId: string | null;
  reason: string;
}

export interface ReportSummaryFilter {
  taskId?: string;
  reportType?: ReportType;
  hasScrap?: boolean;
  startDate?: string;
  endDate?: string;
}

export interface TrackingReportFilter extends TrackingPagination, ReportSummaryFilter {
  stepKeyword?: string;
  operatorKeyword?: string;
  leaderKeyword?: string;
  operatorId?: string;
  unassignedOperator?: boolean;
  processStepId?: string;
  standaloneStep?: boolean;
  stepId?: string;
  personnelId?: string;
}

export interface TrackingCommandContext {
  actorId: string;
  key: string;
  requestId: string;
}

export interface TrackingCardCreationInput {
  stepId: string;
  quantity: number;
  personnelId: string;
  remark?: string | null;
}

export interface TrackingCardBulkCreationInput {
  totalQuantity: number;
  quantityPerCard: number;
  personnelId: string;
  remark?: string | null;
}

export interface TrackingCardScanInput {
  scanMode?: 'tray';
  createIfEmpty?: boolean;
  quantity?: number;
  taskId: string;
  cardNo: string;
  stepId: string;
  personnelId: string;
}

export interface TrackingCardVoidInput {
  version: number;
  reason: string;
}

export interface TrackingVisitCommandInput {
  personnelId: string;
  version: number;
}

export interface AssignTrackingOperatorInput extends TrackingVisitCommandInput {
  operatorId: string;
}

export interface CorrectTrackingReportInput extends AssignTrackingOperatorInput, ReportQuantities {
  reason: string;
}

export abstract class TrackingRepository {
  abstract listCards(filter: TrackingCardFilter): Promise<TrackingPage<TrackingCard>>;
  abstract getCard(cardId: string): Promise<TrackingCardDetail>;
  abstract listTaskOptions(filter: TrackingTaskFilter): Promise<TrackingPage<TrackingTaskOption>>;
  abstract getWorkbench(
    taskId: string,
    statistics: TrackingWorkbenchStatistics,
  ): Promise<TrackingWorkbench>;
  abstract getWorkbenchSopIds(taskId: string, stepId?: string): Promise<Map<string, string[]>>;
  abstract listReports(filter: TrackingReportFilter): Promise<TrackingPage<ProductionReport>>;
  abstract getReportSummary(filter: ReportSummaryFilter): Promise<StepReportSummary[]>;
  abstract reportAuxiliary(
    input: AuxiliaryReportInput | TaskStepReportInput,
    context: TrackingCommandContext,
  ): Promise<string>;
  abstract correctAuxiliaryReport(
    id: string,
    input: CorrectAuxiliaryReportInput,
    context: TrackingCommandContext,
  ): Promise<string>;
  abstract listAuxiliaryCorrections(
    id: string,
    pagination: TrackingPagination,
  ): Promise<TrackingPage<AuxiliaryCorrection>>;
  abstract listReportCorrections(
    visitId: string,
    pagination: TrackingPagination,
  ): Promise<TrackingPage<TrackingReportCorrection>>;

  abstract createCard(
    taskId: string,
    input: TrackingCardCreationInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail>;

  abstract createCards(
    taskId: string,
    input: TrackingCardBulkCreationInput,
    quantities: readonly number[],
    context: TrackingCommandContext,
  ): Promise<CreateTrackingCardsResult>;

  abstract scanCard(
    input: TrackingCardScanInput,
    context: TrackingCommandContext,
    mayCreate: boolean,
  ): Promise<TrackingScanResult>;

  abstract assignOperator(
    visitId: string,
    input: AssignTrackingOperatorInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail>;

  abstract completeVisit(
    visitId: string,
    input: TrackingVisitCommandInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail>;

  abstract correctReport(
    visitId: string,
    input: CorrectTrackingReportInput,
    context: TrackingCommandContext,
  ): Promise<CorrectTrackingReportResult>;

  abstract voidCard(
    cardId: string,
    input: TrackingCardVoidInput,
    context: TrackingCommandContext,
  ): Promise<VoidedTrackingCard>;
}
