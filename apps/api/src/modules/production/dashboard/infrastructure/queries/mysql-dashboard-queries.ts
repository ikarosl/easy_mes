import { withTransaction } from '@mes/database';
import {
  DashboardQueries,
  type OptionKind,
  type OptionQuery,
  type ScheduleQuery,
  type OutputQuery,
  type CardQuery,
  type VisitQuery,
  type DashboardRange,
  type AbnormalityQuery,
  type AbnormalityDetailsQuery,
} from '../../application/dashboard-queries.js';
import { options, schedule, output } from './dashboard-schedule.js';
import { flow, cards, periodFlow, periodVisits } from './dashboard-flow.js';
import { abnormalities, abnormalityDetails } from './dashboard-abnormalities.js';

export class MysqlDashboardQueries extends DashboardQueries {
  options(kind: OptionKind, query: OptionQuery) {
    return withTransaction((db) => options(db, kind, query));
  }
  schedule(query: ScheduleQuery) {
    return withTransaction((db) => schedule(db, query));
  }
  output(query: OutputQuery) {
    return withTransaction((db) => output(db, query));
  }
  flow(taskId: string) {
    return withTransaction((db) => flow(db, taskId));
  }
  cards(taskId: string, query: CardQuery) {
    return withTransaction((db) => cards(db, taskId, query));
  }
  periodFlow(taskId: string, query: DashboardRange) {
    return withTransaction((db) => periodFlow(db, taskId, query));
  }
  periodVisits(taskId: string, query: VisitQuery) {
    return withTransaction((db) => periodVisits(db, taskId, query));
  }
  abnormalities(query: AbnormalityQuery) {
    return withTransaction((db) => abnormalities(db, query));
  }
  abnormalityDetails(query: AbnormalityDetailsQuery) {
    return withTransaction((db) => abnormalityDetails(db, query));
  }
}
