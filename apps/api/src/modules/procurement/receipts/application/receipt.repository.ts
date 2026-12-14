import type { PurchaseSourceOrderType } from '@mes/contracts/inventory';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import type {
  ConfirmReceiptInput,
  ReceiptDetail,
  ReceiptHandling,
  ReceiptLineLocation,
  PurchaseReceiptPage,
  ReceiptPage,
  ReceiptPurchaseOrderDetail,
  ReceiptPurchaseOrderOption,
  ReceiptQuery,
  ReceiptSearchQuery,
  VoidReceiptInput,
} from './purchase-receipt.js';

export interface ReceiptCommandContext {
  actorId: string;
  request: Pick<ApiRequest, 'headersDistinct' | 'requestId'>;
}

interface ReceiptCommandResult {
  id: string;
}

export abstract class ReceiptRepository {
  abstract list(query: ReceiptQuery): Promise<PurchaseReceiptPage>;
  abstract get(
    id: string,
    readableSources: readonly PurchaseSourceOrderType[],
  ): Promise<ReceiptDetail>;
  abstract locateLine(id: string): Promise<ReceiptLineLocation>;
  abstract listHandling(
    id: string,
    query: Pick<ReceiptQuery, 'page' | 'pageSize'>,
  ): Promise<ReceiptPage<ReceiptHandling>>;
  abstract listOrderOptions(
    query: ReceiptSearchQuery,
  ): Promise<ReceiptPage<ReceiptPurchaseOrderOption>>;
  abstract getOrder(id: string): Promise<ReceiptPurchaseOrderDetail>;
  abstract confirm(
    input: ConfirmReceiptInput,
    context: ReceiptCommandContext,
  ): Promise<ReceiptCommandResult>;
  abstract void(
    id: string,
    input: VoidReceiptInput,
    context: ReceiptCommandContext,
  ): Promise<ReceiptCommandResult>;
  abstract recordHandling(
    id: string,
    note: string,
    context: ReceiptCommandContext,
  ): Promise<ReceiptCommandResult>;
}
