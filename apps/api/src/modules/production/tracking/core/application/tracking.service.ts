import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import { Injectable } from '@nestjs/common';
import {
  assertTrackingQuantity,
  splitTrackingCardQuantities,
  type CreateTrackingCardsResult,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingReport,
  type TrackingScanResult,
  type TrackingTask,
  type TrackingWorkbench,
} from '../domain/tracking.js';
import {
  TrackingRepository,
  type TrackingCardBulkCreationInput,
  type TrackingCardCreationInput,
  type TrackingCardFilter,
  type TrackingCardScanInput,
  type TrackingCardVoidInput,
  type TrackingCommandContext,
  type TrackingPage,
  type TrackingReportFilter,
  type TrackingTaskFilter,
} from './tracking.repository.js';

@Injectable()
export class TrackingService {
  constructor(private readonly repository: TrackingRepository) {}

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

  listReports(filter: TrackingReportFilter): Promise<TrackingPage<TrackingReport>> {
    return this.repository.listReports(filter);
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

  voidCard(
    cardId: string,
    input: TrackingCardVoidInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.repository.voidCard(cardId, input, context);
  }
}
