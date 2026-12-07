export {
  assertMaterialDemandCanClose,
  assertNoPendingProductionMaterialDocuments,
  assertNoProductionIssueForWorkOrder,
  assertUnreservedStock,
  materialDemandIssuedTotalsQuery,
  readCurrentMaterialDemandIssuedTotals,
  readMaterialAllocationsForIssue,
  type MaterialAllocationForIssue,
} from './infrastructure/mysql-material-allocation-facts.js';
