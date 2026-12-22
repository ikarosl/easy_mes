import type {
  QuantityChangeScenario,
  TrackingItemMarkChange,
  TrackingItemMarkStatus,
  TrackingResolution,
} from '../domain/tracking-events.js';

export interface TrackingEventCommandContext {
  actorId: string;
  requestId: string;
  key: string;
}

export interface TrackingEventPagination {
  page?: number;
  pageSize?: number;
}

export interface TrackingEventPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TrackingItemMarkQuery extends TrackingEventPagination {
  taskId?: string;
  cardId?: string;
  cardNo?: string;
  keyword?: string;
  status?: TrackingItemMarkStatus | 'occupied';
}

export interface TrackingLabelQuery extends TrackingEventPagination {
  taskStepId?: string;
  keyword?: string;
}

export interface TrackingEventPersonnel {
  personnelId: string;
  personnelCode: string;
  personnelName: string;
  createdBy: string;
  createdAt: string;
}

export interface TrackingItemMark extends TrackingEventPersonnel {
  id: string;
  cardId: string;
  cardNo: string;
  taskId: string;
  taskNo: string;
  cardVersion: number;
  markCode: string;
  status: TrackingItemMarkStatus;
  version: number;
  canClear: boolean;
  scrapAbnormalityId: string | null;
  hasLaterCompletedVisit: boolean;
  unbindReason: string | null;
}

export interface TrackingItemMarkAvailability {
  markCode: string;
  available: boolean;
}

export interface SaveTrackingItemMarksInput {
  trayId?: string;
  personnelId: string;
  reason: string | null;
  changes: TrackingItemMarkChange[];
}

export interface SaveTrackingItemMarksResult {
  changedCount: number;
}

export interface TrackingScrappedItemMark {
  itemMarkId: string;
  markCode: string;
}

export interface TrackingScrappedItemMarkDetail extends TrackingScrappedItemMark {
  currentMarkCode: string | null;
}

export interface TrackingScrapReport {
  scrapQuantity: number;
  reportedQuantity: number;
  actualScrapQuantity: number;
  quantitiesCorrected: boolean;
  canCorrect: boolean;
  correctionDeadline: string;
}

export interface TrackingAbnormality extends TrackingEventPersonnel {
  id: string;
  cardId: string;
  visitId: string | null;
  workReportId: string | null;
  hasLaterCompletedVisit: boolean;
  report: TrackingScrapReport | null;
  quantityBlockedReason: string | null;
  taskStepId: string | null;
  taskStepName: string | null;
  operatorId: string | null;
  operatorCode: string | null;
  operatorName: string | null;
  relatedTaskStepId: string | null;
  relatedTaskStepName: string | null;
  resolution: TrackingResolution;
  quantity: number;
  labels: string[];
  scrappedItemMarks: TrackingScrappedItemMarkDetail[];
}

export interface CreateTrackingAbnormalityInput {
  version: number;
  personnelId: string;
  relatedTaskStepId: string | null;
  resolution: TrackingResolution;
  quantity: number;
  labels: string[];
  scrappedItemMarkIds: string[];
}

export interface CorrectTrackingScrapInput {
  correctReport: boolean;
  quantity: number;
  version: number;
  personnelId: string;
  scrappedItemMarkIds: string[];
  reason: string;
}

export interface TrackingQuantityChange extends TrackingEventPersonnel {
  id: string;
  cardId: string;
  abnormalityId: string | null;
  scenario: QuantityChangeScenario;
  previousQuantity: number;
  quantity: number;
  reason: string | null;
}

export interface AdjustTrackingQuantityInput {
  version: number;
  personnelId: string;
  quantity: number;
  reason: string;
}

export interface TrackingCardEventResult {
  id: string;
  cardId: string;
  cardVersion: number;
  currentQuantity: number;
}

export abstract class TrackingEventsRepository {
  abstract listItemMarks(
    query: TrackingItemMarkQuery,
  ): Promise<TrackingEventPage<TrackingItemMark>>;

  abstract itemMarkAvailability(
    markCodes: readonly string[],
  ): Promise<TrackingItemMarkAvailability[]>;

  abstract saveItemMarks(
    taskId: string,
    input: SaveTrackingItemMarksInput,
    context: TrackingEventCommandContext,
  ): Promise<SaveTrackingItemMarksResult>;

  abstract listAbnormalityLabels(query: TrackingLabelQuery): Promise<TrackingEventPage<string>>;

  abstract getAbnormality(cardId: string, abnormalityId: string): Promise<TrackingAbnormality>;

  abstract listAbnormalities(
    cardId: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingAbnormality>>;

  abstract createAbnormality(
    cardId: string,
    input: CreateTrackingAbnormalityInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult>;

  abstract correctScrap(
    cardId: string,
    abnormalityId: string,
    input: CorrectTrackingScrapInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult>;

  abstract listQuantityChanges(
    cardId: string,
    query: TrackingEventPagination,
  ): Promise<TrackingEventPage<TrackingQuantityChange>>;

  abstract adjustQuantity(
    cardId: string,
    input: AdjustTrackingQuantityInput,
    context: TrackingEventCommandContext,
  ): Promise<TrackingCardEventResult>;
}
