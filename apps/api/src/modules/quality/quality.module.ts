import { Module } from '@nestjs/common';
import {
  IncomingInspectionReportRepository,
  IncomingInspectionReports,
} from './application/incoming-inspection-reports.js';
import { MysqlIncomingInspectionReports } from './infrastructure/mysql-incoming-inspection-reports.js';

@Module({
  providers: [
    IncomingInspectionReports,
    { provide: IncomingInspectionReportRepository, useClass: MysqlIncomingInspectionReports },
  ],
  exports: [IncomingInspectionReports],
})
export class QualityModule {}
