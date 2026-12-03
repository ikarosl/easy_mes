import { Module } from '@nestjs/common';
import { ReceiptRepository } from './application/receipt.repository.js';
import { MysqlReceiptRepository } from './infrastructure/mysql-receipt.repository.js';
import { ReceiptController } from './presentation/http/receipt.controller.js';

@Module({
  controllers: [ReceiptController],
  providers: [{ provide: ReceiptRepository, useClass: MysqlReceiptRepository }],
})
export class ReceiptModule {}
