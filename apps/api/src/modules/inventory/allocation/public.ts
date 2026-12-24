export {
  assertMaterialDemandCanClose,
  assertNoPendingProductionMaterialDocuments,
  assertNoProductionIssueForWorkOrder,
  assertUnreservedStock,
  materialDemandIssuedTotalsQuery,
  readCurrentMaterialDemandIssuedTotals,
  readMaterialDemandIssuedTotals,
  readMaterialAllocationsForIssue,
  readMaterialDemandAllocations,
  type MaterialAllocationForIssue,
} from './infrastructure/mysql-material-allocation-facts.js';
export { markMaterialAllocationsIssued } from './infrastructure/mysql-material-allocation-write.js';
