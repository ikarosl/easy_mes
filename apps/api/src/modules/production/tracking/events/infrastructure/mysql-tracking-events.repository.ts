import {
  trackingScrapCorrectionAuditAction,
  workOrderQuantityMax,
} from '@mes/contracts/production';
import { getPool, withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection } from 'mysql2/promise';
import { executeIdempotently } from '../../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { TrackingPersonnelDirectory } from '../../../../identity/public.js';
import { ProductionTrackingRouteSteps } from '../../../../product/public.js';
import { workOrderVersionMax } from '../../../domain/work-order.js';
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
} from '../application/tracking-events.repository.js';
import {
  correctTrackingScrap,
  createTrackingAbnormality,
  readTrackingLabelRouteStep,
} from './mysql-tracking-abnormalities.js';
import {
  readTrackingAbnormalities,
  readTrackingAbnormality,
  readTrackingItemMarkAvailability,
  readTrackingItemMarkHistory,
  readTrackingItemMarks,
  readTrackingLabelPage,
  readTrackingQuantityChanges,
} from './queries/mysql-tracking-event-queries.js';
import { saveTrackingItemMarks } from './mysql-tracking-item-marks.js';
import { adjustTrackingQuantity } from './mysql-tracking-quantity.js';

@Injectable()
export class MysqlTrackingEventsRepository extends TrackingEventsRepository {
  constructor(
    private readonly personnel: TrackingPersonnelDirectory,
    private readonly routeSteps: ProductionTrackingRouteSteps,
  ) {
    super();
  }

  listItemMarks(query: TrackingItemMarkQuery): Promise<TrackingEventPage<TrackingItemMark>> {
    return withTransaction((db) => readTrackingItemMarks(db, query));
  }

  itemMarkAvailability(markCodes: readonly string[]): Promise<TrackingItemMarkAvailability[]> {
    return readTrackingItemMarkAvailability(getPool(), markCodes);
  }

  listItemMarkHistory(
    id: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingItemMarkHistory>> {
    return withTransaction((db) => readTrackingItemMarkHistory(db, id, query));
  }

  saveItemMarks(
    taskId: string,
    input: SaveTrackingItemMarksInput,
    context: TrackingEventCommandContext,
  ): Promise<SaveTrackingItemMarksResult> {
    return executeTrackingEvent(
      'production.tracking.item_mark.save',
      { taskId, ...input },
      context,
      decodeItemMarkSaveResult,
      (db) =>
        saveTrackingItemMarks(db, taskId, input, context.actorId, () =>
          this.personnel.requireActive(input.personnelId, db),
        ),
    );
  }

  listAbnormalityLabels(query: TrackingLabelQuery): Promise<TrackingEventPage<string>> {
    return withTransaction(async (db) => {
      const processStepId = query.taskStepId
        ? await this.routeSteps.lookupProcessStepId(
            await readTrackingLabelRouteStep(db, query.taskStepId),
            db,
          )
        : null;
      return readTrackingLabelPage(db, processStepId, query);
    });
  }

  listAbnormalities(
    cardId: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingAbnormality>> {
    return withTransaction((db) => readTrackingAbnormalities(db, cardId, query));
  }

  getAbnormality(cardId: string, abnormalityId: string): Promise<TrackingAbnormality> {
    return withTransaction((db) => readTrackingAbnormality(db, cardId, abnormalityId));
  }

  createAbnormality(
    cardId: string,
    input: CreateTrackingAbnormalityInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult> {
    return executeTrackingEvent(
      'production.tracking.abnormality.create',
      { cardId, ...input },
      context,
      decodeCardEventResult,
      (db) =>
        createTrackingAbnormality(
          db,
          cardId,
          input,
          context.actorId,
          () => this.personnel.requireActive(input.personnelId, db),
          (routeStepId) => this.routeSteps.lookupProcessStepId(routeStepId, db),
        ),
    );
  }

  correctScrap(
    cardId: string,
    abnormalityId: string,
    input: CorrectTrackingScrapInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult> {
    return executeTrackingEvent(
      trackingScrapCorrectionAuditAction,
      { cardId, abnormalityId, ...input },
      context,
      decodeCardEventResult,
      (db) => correctTrackingScrap(db, cardId, abnormalityId, input, context.actorId),
    );
  }

  listQuantityChanges(
    cardId: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingQuantityChange>> {
    return withTransaction((db) => readTrackingQuantityChanges(db, cardId, query));
  }

  adjustQuantity(
    cardId: string,
    input: AdjustTrackingQuantityInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult> {
    return executeTrackingEvent(
      'production.tracking.quantity.adjust',
      { cardId, ...input },
      context,
      decodeCardEventResult,
      (db) =>
        adjustTrackingQuantity(db, cardId, input, context.actorId, () =>
          this.personnel.requireActive(input.personnelId, db),
        ),
    );
  }
}

function executeTrackingEvent<T>(
  scope: string,
  input: object,
  context: TrackingEventCommandContext,
  decodeResult: (value: unknown) => T,
  work: (db: PoolConnection) => Promise<T>,
): Promise<T> {
  return executeIdempotently({ ...context, scope, input, decodeResult }, () =>
    withTransaction(work),
  );
}

function decodeItemMarkSaveResult(value: unknown): SaveTrackingItemMarksResult {
  if (typeof value !== 'object' || value === null || !('changedCount' in value)) {
    throw new Error('保存实物码结果无效');
  }
  const { changedCount } = value;
  if (!inIntegerRange(changedCount, 1, workOrderQuantityMax)) {
    throw new Error('实物码保存数量无效');
  }
  return { changedCount };
}

function decodeCardEventResult(value: unknown): TrackingCardEventResult {
  if (typeof value !== 'object' || value === null) throw new Error('追踪卡办理结果无效');
  const { id, cardId, cardVersion, currentQuantity } = value as Record<string, unknown>;
  if (
    !isDatabaseId(id) ||
    !isDatabaseId(cardId) ||
    !inIntegerRange(cardVersion, 1, workOrderVersionMax) ||
    !inIntegerRange(currentQuantity, 0, workOrderQuantityMax)
  ) {
    throw new Error('追踪卡办理结果字段无效');
  }
  return { id, cardId, cardVersion, currentQuantity };
}

function inIntegerRange(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum
  );
}
