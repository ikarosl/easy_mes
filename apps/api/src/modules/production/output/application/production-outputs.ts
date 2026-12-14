import type {
  TrackingCommandContext,
  TrackingPage,
  TrackingPagination,
} from '../../tracking/core/application/tracking.repository.js';
import type { OutputCard, ProductionOutputCandidate } from '../domain/production-output.js';
export type { OutputCard, ProductionOutputCandidate } from '../domain/production-output.js';

export interface OutputCandidateQuery extends TrackingPagination {
  scan?: string;
}

export interface OutputTask {
  taskId: string;
  taskNo: string;
  productCode: string;
  productName: string;
  unit: string;
  plannedQuantity: number;
  version: number;
}

export interface ManualOutput {
  quantity: number;
  remark: string | null;
}

export type ConfirmOutputs = { version: number } & ({ cards: OutputCard[] } | ManualOutput);

export interface RevokeOutput {
  version: number;
  reason: string;
}

export abstract class ProductionOutputs {
  abstract listCandidates(
    taskId: string,
    query: OutputCandidateQuery,
  ): Promise<OutputTask & TrackingPage<ProductionOutputCandidate>>;

  abstract confirm(
    taskId: string,
    input: ConfirmOutputs,
    context: TrackingCommandContext,
  ): Promise<{ ids: string[] }>;

  abstract revoke(
    outputId: string,
    input: RevokeOutput,
    context: TrackingCommandContext,
  ): Promise<{ id: string }>;
}
