import type {
  TrackingCommandContext,
  TrackingPage,
  TrackingPagination,
} from '../../core/application/tracking.repository.js';

export const manualReleaseReasons = ['final_inspection', 'scrapped'] as const;
export type TrayReleaseReason = (typeof manualReleaseReasons)[number];
export interface BakingTray {
  releaseReason: TrayReleaseReason | null;
  id: string;
  trayNo: string;
  cardNo: string | null;
  remark: string;
  version: number;
}
export interface BakingTrayFilter extends TrackingPagination {
  keyword?: string;
  occupied?: boolean;
}
export type TrayChange =
  | { action: 'register'; remark: string }
  | { action: 'edit'; id: string; version: number; remark: string }
  | { action: 'bind'; id: string; version: number; cardNo: string }
  | { action: 'unbind'; id: string; version: number; reason: TrayReleaseReason }
  | { action: 'remove'; id: string; version: number };

export abstract class BakingTrays {
  abstract registerBatch(
    quantity: number,
    remark: string,
    context: TrackingCommandContext,
  ): Promise<{ ids: string[] }>;
  abstract list(filter: BakingTrayFilter): Promise<TrackingPage<BakingTray>>;
  abstract change(change: TrayChange, context: TrackingCommandContext): Promise<{ id: string }>;
}
