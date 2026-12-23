import { computed } from 'vue';
import type {
  AuxiliaryCorrectionDto,
  TrackingReportCorrectionDto,
} from '../../../api/generated/api.schemas';
import {
  listAuxiliaryCorrections,
  listProductionTrackingReportCorrections,
} from '../../../api/generated/production-tracking';
import { useChangeHistory } from '../../../composables/use-change-history';
import { changeHistoryEntryMeta, type ChangeHistoryEntry } from '../../../utils/change-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { trackingPersonnelLabel, trackingQuantity } from './tracking-presentation';
import type { ProductionReport } from './tracking-requests';

type Correction = TrackingReportCorrectionDto | AuxiliaryCorrectionDto;

export function useReportCorrectionHistory(
  report: ProductionReport,
  scope: WorkOrderPageScope,
  visible: () => boolean,
) {
  return useChangeHistory<string, Correction>(
    computed(() => (report.reportType === 'tracking' ? report.visitId : report.id)),
    { isCurrent: scope.isCurrent, isActive: () => visible() && scope.isActive() },
    async (id, pagination, signal) => {
      const options = { signal, skipErrorHandling: true };
      const list =
        report.reportType === 'tracking'
          ? listProductionTrackingReportCorrections
          : listAuxiliaryCorrections;
      return (await list(id, pagination, options)).data;
    },
    presentCorrection,
  );
}

function presentCorrection(row: Correction): ChangeHistoryEntry {
  const auxiliary = 'previousStep' in row;
  const fields = [
    {
      label: '操作员',
      before: auxiliary
        ? row.previousOperator
        : trackingPersonnelLabel(row.previousOperatorCode, row.previousOperatorName),
      after: auxiliary ? row.operator : trackingPersonnelLabel(row.operatorCode, row.operatorName),
    },
  ];
  if (auxiliary) fields.push({ label: '工序', before: row.previousStep, after: row.step });
  fields.push(
    {
      label: '投入量',
      before: trackingQuantity(row.previousInputQuantity),
      after: trackingQuantity(row.inputQuantity),
    },
    {
      label: '报废量',
      before: trackingQuantity(row.previousScrapQuantity),
      after: trackingQuantity(row.scrapQuantity),
    },
    {
      label: '报工量',
      before: trackingQuantity(auxiliary ? row.previousQuantity : row.previousReportedQuantity),
      after: trackingQuantity(auxiliary ? row.quantity : row.reportedQuantity),
    },
  );
  return {
    ...changeHistoryEntryMeta({
      id: row.id,
      actorId: row.createdBy,
      actorName: null,
      createdAt: row.createdAt,
    }),
    title: auxiliary ? '更正辅助报工' : '更正报工',
    fields: [
      ...fields.filter((field) => field.before !== field.after),
      { label: '更正组长', after: trackingPersonnelLabel(row.personnelCode, row.personnelName) },
    ],
    reason: row.reason,
  };
}
