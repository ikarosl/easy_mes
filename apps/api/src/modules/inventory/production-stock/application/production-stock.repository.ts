import type {
  StockCancelInput,
  StockVersionInput,
  StockWriteContext,
  StockWriteResult,
} from '../../application/inventory.repository.js';
import type { InventoryPage } from '../../application/stock-queries.js';

export interface ProductionStockSearch {
  page?: number;
  pageSize?: number;
  taskNo?: string;
  workOrderNo?: string;
  productKeyword?: string;
}

export interface ProductionStockCandidateSearch extends Pick<
  ProductionStockSearch,
  'page' | 'pageSize'
> {
  taskId: string;
  itemKeyword?: string;
  batchCode?: string;
}

export interface ProductionReturnCandidateSearch extends ProductionStockCandidateSearch {
  issueOrderNo?: string;
}

export interface ProductionStockTaskOption {
  taskId: string;
  taskNo: string;
  workOrderId: string | null;
  workOrderNo: string | null;
  productId: string;
  productCode: string;
  productName: string;
}

interface ProductionStockCandidate {
  batchId: string;
  batchCode: string;
  materialId: string;
  code: string;
  name: string;
  unit: string;
  availableQuantity: string;
}

export interface ProductionIssueCandidate extends ProductionStockCandidate {
  allocationId: string;
  demandId: string;
}

export interface ProductionReturnCandidate extends ProductionStockCandidate {
  originalIssueDetailId: string;
  originalIssueOrderId: string;
  originalIssueOrderNo: string;
  originalIssueLineNo: number;
  issuedQuantity: string;
  returnedQuantity: string;
  pendingReturnQuantity: string;
}

export interface ProductionIssueLineInput {
  allocationId: string;
  remark?: string | null;
}

export interface ProductionReturnLineInput {
  originalIssueDetailId: string;
  quantity: number;
  remark?: string | null;
}

interface ProductionStockDraftInput {
  taskId: string;
  remark?: string | null;
}

export interface ProductionIssueInput extends ProductionStockDraftInput {
  lines: ProductionIssueLineInput[];
}

export interface ProductionReturnInput extends ProductionStockDraftInput {
  lines: ProductionReturnLineInput[];
}

export abstract class ProductionStockRepository {
  abstract listIssueTaskOptions(
    query: ProductionStockSearch,
  ): Promise<InventoryPage<ProductionStockTaskOption>>;
  abstract listReturnTaskOptions(
    query: ProductionStockSearch,
  ): Promise<InventoryPage<ProductionStockTaskOption>>;
  abstract listIssueCandidates(
    query: ProductionStockCandidateSearch,
  ): Promise<InventoryPage<ProductionIssueCandidate>>;
  abstract listReturnCandidates(
    query: ProductionReturnCandidateSearch,
  ): Promise<InventoryPage<ProductionReturnCandidate>>;
  abstract createIssue(
    input: ProductionIssueInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract createReturn(
    input: ProductionReturnInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract confirmIssue(
    id: string,
    input: StockVersionInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract confirmReturn(
    id: string,
    input: StockVersionInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract cancelIssue(
    id: string,
    input: StockCancelInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract cancelReturn(
    id: string,
    input: StockCancelInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
}
