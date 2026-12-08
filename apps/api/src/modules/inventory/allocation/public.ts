export {
  assertMaterialDemandCanClose,
  assertNoPendingProductionMaterialDocuments,
  assertNoProductionIssueForWorkOrder,
  assertUnreservedStock,
  materialDemandIssuedTotalsQuery,
  readCurrentMaterialDemandIssuedTotals,
  readMaterialAllocationsForIssue,
  readMaterialDemandAllocations,
  type MaterialAllocationForIssue,
} from './infrastructure/mysql-material-allocation-facts.js';
export { markMaterialAllocationsIssued } from './infrastructure/mysql-material-allocation-write.js';
