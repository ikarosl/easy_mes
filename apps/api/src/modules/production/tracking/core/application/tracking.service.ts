import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import { ProcessStepService } from '../../../../product/processes/public.js';
import { Injectable } from '@nestjs/common';
import {
  assertTrackingQuantity,
  assertAuxiliaryQuantities,
  splitTrackingCardQuantities,
  type CreateTrackingCardsResult,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingOperatorCorrection,
  type ProductionReport,
  type StepReportSummary,
  type TrackingScanResult,
  type TrackingTask,
  type TrackingWorkbench,
} from '../domain/tracking.js';
import {
  TrackingRepository,
  type AuxiliaryReportInput,
  type TaskStepReportInput,
  type CorrectAuxiliaryReportInput,
  type AssignTrackingOperatorInput,
  type CorrectTrackingOperatorInput,
  type ReportDateRange,
  type TrackingCardBulkCreationInput,
  type TrackingCardCreationInput,
  type TrackingCardFilter,
  type TrackingCardScanInput,
  type TrackingCardVoidInput,
  type TrackingCommandContext,
  type TrackingPage,
  type TrackingPagination,
  type TrackingReportFilter,
  type TrackingTaskFilter,
  type TrackingVisitCommandInput,
} from './tracking.repository.js';

function assertReportDates({ startDate, endDate }: Partial<ReportDateRange>): void {
  if (startDate && endDate && startDate > endDate)
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '开始日期不能晚于结束日期');
}

@Injectable()
export class TrackingService {
  constructor(
    private readonly repository: TrackingRepository,
    private readonly steps: ProcessStepService,
  ) {}

  listCards(filter: TrackingCardFilter): Promise<TrackingPage<TrackingCard>> {
    return this.repository.listCards({
      ...filter,
      keyword: filter.keyword === undefined ? undefined : normalizeTrackingCardNo(filter.keyword),
    });
  }

  getCard(cardId: string): Promise<TrackingCardDetail> {
    return this.repository.getCard(cardId);
  }

  listTaskOptions(filter: TrackingTaskFilter): Promise<TrackingPage<TrackingTask>> {
    return this.repository.listTaskOptions(filter);
  }

  getWorkbench(taskId: string, includeSummary?: boolean): Promise<TrackingWorkbench> {
    return this.repository.getWorkbench(taskId, includeSummary);
  }

  listAuxiliarySteps() {
    return this.steps.listAuxiliarySteps();
  }

  async reportAuxiliary(
    input: AuxiliaryReportInput | TaskStepReportInput,
    context: TrackingCommandContext,
  ): Promise<{ id: string }> {
    assertAuxiliaryQuantities(input);
    return { id: await this.repository.reportAuxiliary(input, context) };
  }

  async correctAuxiliaryReport(
    id: string,
    input: CorrectAuxiliaryReportInput,
    context: TrackingCommandContext,
  ): Promise<{ id: string }> {
    assertAuxiliaryQuantities(input);
    return { id: await this.repository.correctAuxiliaryReport(id, input, context) };
  }

  listAuxiliaryCorrections(id: string, pagination: TrackingPagination) {
    return this.repository.listAuxiliaryCorrections(id, pagination);
  }

  getReportSummary(range: ReportDateRange): Promise<StepReportSummary[]> {
    assertReportDates(range);
    return this.repository.getReportSummary(range);
  }

  listReports(filter: TrackingReportFilter): Promise<TrackingPage<ProductionReport>> {
    assertReportDates(filter);
    return this.repository.listReports(filter);
  }

  listOperatorCorrections(
    visitId: string,
    pagination: TrackingPagination,
  ): Promise<TrackingPage<TrackingOperatorCorrection>> {
    return this.repository.listOperatorCorrections(visitId, pagination);
  }

  createCard(
    taskId: string,
    input: TrackingCardCreationInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    assertTrackingQuantity(input.quantity);
    return this.repository.createCard(
      taskId,
      { ...input, remark: input.remark?.trim() || null },
      context,
    );
  }

  createCards(
    taskId: string,
    input: TrackingCardBulkCreationInput,
    context: TrackingCommandContext,
  ): Promise<CreateTrackingCardsResult> {
    const quantities = splitTrackingCardQuantities(input.totalQuantity, input.quantityPerCard);
    return this.repository.createCards(
      taskId,
      { ...input, remark: input.remark?.trim() || null },
      quantities,
      context,
    );
  }

  scanCard(
    input: TrackingCardScanInput,
    context: TrackingCommandContext,
    mayCreate: boolean,
  ): Promise<TrackingScanResult> {
    return this.repository.scanCard(
      {
        ...input,
        cardNo:
          input.scanMode === 'tray' ? input.cardNo.trim() : normalizeTrackingCardNo(input.cardNo),
      },
      context,
      mayCreate,
    );
  }

  assignOperator(
    visitId: string,
    input: AssignTrackingOperatorInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.repository.assignOperator(visitId, input, context);
  }

  completeVisit(
    visitId: string,
    input: TrackingVisitCommandInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.repository.completeVisit(visitId, input, context);
  }

  correctOperator(
    visitId: string,
    input: CorrectTrackingOperatorInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.repository.correctOperator(visitId, input, context);
  }

  voidCard(
    cardId: string,
    input: TrackingCardVoidInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.repository.voidCard(cardId, input, context);
  }
}
