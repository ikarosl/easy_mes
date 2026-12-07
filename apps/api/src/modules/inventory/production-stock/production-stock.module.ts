import { Module } from '@nestjs/common';
import { ProductionStockRepository } from './application/production-stock.repository.js';
import {
  cancelProductionIssue,
  confirmProductionIssue,
  createProductionIssue,
} from './infrastructure/production-issue-write.js';
import {
  cancelProductionReturn,
  confirmProductionReturn,
  createProductionReturn,
} from './infrastructure/production-return-write.js';
import {
  listIssueCandidates,
  listIssueTaskOptions,
  listReturnCandidates,
  listReturnTaskOptions,
} from './infrastructure/queries/production-stock-queries.js';
import { ProductionStockController } from './presentation/production-stock.controller.js';

const productionStockRepository = {
  listIssueCandidates,
  listIssueTaskOptions,
  listReturnCandidates,
  listReturnTaskOptions,
  createIssue: createProductionIssue,
  createReturn: createProductionReturn,
  confirmIssue: confirmProductionIssue,
  confirmReturn: confirmProductionReturn,
  cancelIssue: cancelProductionIssue,
  cancelReturn: cancelProductionReturn,
} satisfies ProductionStockRepository;

@Module({
  controllers: [ProductionStockController],
  providers: [{ provide: ProductionStockRepository, useValue: productionStockRepository }],
})
export class ProductionStockModule {}
