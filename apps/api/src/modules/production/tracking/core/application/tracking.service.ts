import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import { TECHNICAL_FILE_MIME_TYPES_BY_EXTENSION } from '@mes/utils';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import {
  AttachmentService,
  requireValidAttachmentMediaType,
  type AttachmentContent,
} from '../../../../attachment/public.js';
import { ProcessStepService } from '../../../../product/processes/public.js';
import { Injectable } from '@nestjs/common';
import {
  assertTrackingQuantity,
  assertReportQuantities,
  splitTrackingCardQuantities,
  type CorrectTrackingReportResult,
  type CreateTrackingCardsResult,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingReportCorrection,
  type ProductionReport,
  type StepReportSummary,
  type TrackingScanResult,
  type TrackingTaskOption,
  type TrackingWorkbenchStatistics,
  type VoidedTrackingCard,
} from '../domain/tracking.js';
import {
  TrackingRepository,
  type AuxiliaryReportInput,
  type TaskStepReportInput,
  type CorrectAuxiliaryReportInput,
  type AssignTrackingOperatorInput,
  type CorrectTrackingReportInput,
  type ReportSummaryFilter,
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

const previewExtensions = [
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'dxf',
  'dwg',
] as const;
export const workbenchSopMimeTypes: ReadonlySet<string> = new Set(
  previewExtensions.flatMap((extension) => TECHNICAL_FILE_MIME_TYPES_BY_EXTENSION[extension]),
);

function assertReportDates({ startDate, endDate }: ReportSummaryFilter): void {
  if (startDate && endDate && startDate > endDate)
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '开始日期不能晚于结束日期');
}

@Injectable()
export class TrackingService {
  constructor(
    private readonly repository: TrackingRepository,
    private readonly steps: ProcessStepService,
    private readonly attachments: AttachmentService,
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

  listTaskOptions(filter: TrackingTaskFilter): Promise<TrackingPage<TrackingTaskOption>> {
    return this.repository.listTaskOptions(filter);
  }

  async getWorkbench(
    taskId: string,
    statistics: TrackingWorkbenchStatistics,
    includeSops: boolean,
  ) {
    const workbench = await this.repository.getWorkbench(taskId, statistics);
    const idsByStep =
      includeSops && workbench.steps.length
        ? await this.repository.getWorkbenchSopIds(taskId)
        : new Map<string, string[]>();
    const ids = [...idsByStep.values()].flat();
    const files = ids.length ? await this.attachments.getTechnicalFileNames(ids, 'sop', true) : [];
    const byId = new Map(files.map((file) => [file.id, file]));
    return {
      ...workbench,
      steps: workbench.steps.map((step) => ({
        ...step,
        sopFiles: (idsByStep.get(step.id) ?? []).flatMap((id) => byId.get(id) ?? []),
      })),
    };
  }

  async getWorkbenchStepSopContent(
    taskId: string,
    stepId: string,
    fileId: string,
  ): Promise<AttachmentContent> {
    const ids = await this.repository.getWorkbenchSopIds(taskId, stepId);
    const [file] = ids.get(stepId)?.includes(fileId)
      ? await this.attachments.getManyTechnicalFiles([fileId])
      : [];
    if (
      file?.fileType !== 'sop' ||
      file.status !== 1 ||
      !workbenchSopMimeTypes.has(file.mimeType)
    ) {
      throw new BusinessRuleError(
        'not-found',
        'PRODUCTION_TASK_STEP_SOP_NOT_FOUND',
        '找不到这道任务工序可预览的 SOP',
      );
    }
    // CAD 的通用二进制类型必须同时匹配图纸扩展名。
    requireValidAttachmentMediaType(file.originalName, file.mimeType);
    return this.attachments.readCurrent(fileId);
  }

  listAuxiliarySteps() {
    return this.steps.listAuxiliarySteps();
  }

  async reportAuxiliary(
    input: AuxiliaryReportInput | TaskStepReportInput,
    context: TrackingCommandContext,
  ): Promise<{ id: string }> {
    assertReportQuantities(input);
    return { id: await this.repository.reportAuxiliary(input, context) };
  }

  async correctAuxiliaryReport(
    id: string,
    input: CorrectAuxiliaryReportInput,
    context: TrackingCommandContext,
  ): Promise<{ id: string }> {
    assertReportQuantities(input);
    return { id: await this.repository.correctAuxiliaryReport(id, input, context) };
  }

  listAuxiliaryCorrections(id: string, pagination: TrackingPagination) {
    return this.repository.listAuxiliaryCorrections(id, pagination);
  }

  getReportSummary(filter: ReportSummaryFilter): Promise<StepReportSummary[]> {
    const { taskId, startDate, endDate } = filter;
    if (!(startDate && endDate) && !(taskId && !startDate && !endDate))
      throw new BusinessRuleError(
        'invalid-input',
        'VALIDATION_ERROR',
        '请选择完整的报工日期区间，或选择一张任务查看任务全程',
      );
    assertReportDates(filter);
    return this.repository.getReportSummary(filter);
  }

  listReports(filter: TrackingReportFilter): Promise<TrackingPage<ProductionReport>> {
    assertReportDates(filter);
    return this.repository.listReports(filter);
  }

  listReportCorrections(
    visitId: string,
    pagination: TrackingPagination,
  ): Promise<TrackingPage<TrackingReportCorrection>> {
    return this.repository.listReportCorrections(visitId, pagination);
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

  correctReport(
    visitId: string,
    input: CorrectTrackingReportInput,
    context: TrackingCommandContext,
  ): Promise<CorrectTrackingReportResult> {
    return this.repository.correctReport(visitId, input, context);
  }

  voidCard(
    cardId: string,
    input: TrackingCardVoidInput,
    context: TrackingCommandContext,
  ): Promise<VoidedTrackingCard> {
    return this.repository.voidCard(cardId, input, context);
  }
}
