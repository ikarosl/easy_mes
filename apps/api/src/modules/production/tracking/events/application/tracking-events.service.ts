import { Injectable } from '@nestjs/common';
import { invalidInput, normalizeTrackingMarkCode } from '../domain/tracking-events.js';
import {
  TrackingEventsRepository,
  type AdjustTrackingQuantityInput,
  type CorrectTrackingScrapInput,
  type CreateTrackingAbnormalityInput,
  type SaveTrackingItemMarksInput,
  type SaveTrackingItemMarksResult,
  type TrackingAbnormality,
  type TrackingCardEventResult,
  type TrackingEventCommandContext,
  type TrackingEventPage,
  type TrackingEventPagination,
  type TrackingItemMark,
  type TrackingItemMarkAvailability,
  type TrackingItemMarkHistory,
  type TrackingItemMarkQuery,
  type TrackingLabelQuery,
  type TrackingQuantityChange,
} from './tracking-events.repository.js';

@Injectable()
export class TrackingEventsService {
  constructor(private readonly repository: TrackingEventsRepository) {}

  listItemMarks(query: TrackingItemMarkQuery): Promise<TrackingEventPage<TrackingItemMark>> {
    return this.repository.listItemMarks({
      ...query,
      cardNo: query.cardNo?.trim() || undefined,
      keyword: query.keyword ? normalizeTrackingMarkCode(query.keyword.trim()) : undefined,
    });
  }

  async itemMarkAvailability(
    markCodes: readonly string[],
  ): Promise<{ items: TrackingItemMarkAvailability[] }> {
    return { items: await this.repository.itemMarkAvailability(markCodes) };
  }

  listItemMarkHistory(
    id: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingItemMarkHistory>> {
    return this.repository.listItemMarkHistory(id, query);
  }

  saveItemMarks(
    taskId: string,
    input: Omit<SaveTrackingItemMarksInput, 'reason'> & { reason?: string },
    context: TrackingEventCommandContext,
  ): Promise<SaveTrackingItemMarksResult> {
    const reason = input.reason?.trim() || null;
    const changes = input.changes.map(
      ({ cardId, cardVersion, markId, previousMarkCode, version, markCode }) => ({
        cardId,
        cardVersion,
        markId,
        previousMarkCode,
        version,
        markCode,
      }),
    );
    return this.repository.saveItemMarks(taskId, { ...input, reason, changes }, context);
  }

  listAbnormalityLabels(query: TrackingLabelQuery): Promise<TrackingEventPage<string>> {
    return this.repository.listAbnormalityLabels({
      ...query,
      keyword: query.keyword?.trim() || undefined,
    });
  }

  listAbnormalities(
    cardId: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingAbnormality>> {
    return this.repository.listAbnormalities(cardId, query);
  }

  getAbnormality(cardId: string, abnormalityId: string): Promise<TrackingAbnormality> {
    return this.repository.getAbnormality(cardId, abnormalityId);
  }

  createAbnormality(
    cardId: string,
    input: Omit<CreateTrackingAbnormalityInput, 'relatedTaskStepId' | 'scrappedItemMarkIds'> & {
      relatedTaskStepId?: string | null;
      scrappedItemMarkIds?: string[];
    },
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult> {
    const labels = [...new Set(input.labels.map((label) => label.trim()))];
    if (labels.includes('')) invalidInput('异常描述不能为空');
    const scrappedItemMarkIds = input.scrappedItemMarkIds ?? [];
    if (input.resolution === 'repair' && scrappedItemMarkIds.length > 0) {
      invalidInput('返修登记不能选择报废实物码');
    }
    return this.repository.createAbnormality(
      cardId,
      { ...input, labels, relatedTaskStepId: input.relatedTaskStepId ?? null, scrappedItemMarkIds },
      context,
    );
  }

  correctScrap(
    cardId: string,
    abnormalityId: string,
    input: CorrectTrackingScrapInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult> {
    return this.repository.correctScrap(cardId, abnormalityId, input, context);
  }

  listQuantityChanges(
    cardId: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingQuantityChange>> {
    return this.repository.listQuantityChanges(cardId, query);
  }

  adjustQuantity(
    cardId: string,
    input: AdjustTrackingQuantityInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult> {
    return this.repository.adjustQuantity(cardId, input, context);
  }
}
