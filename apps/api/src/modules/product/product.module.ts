import { Module } from '@nestjs/common';
import { AttachmentModule } from '../attachment/public.js';
import {
  ProductCategoryRepository,
  ProductRepository,
} from './application/ports/product.repository.js';
import { ProductService } from './application/product.service.js';
import { MysqlProductCategoryRepository } from './infrastructure/mysql-product-category.repository.js';
import { MysqlProductRepository } from './infrastructure/mysql-product.repository.js';
import { MaterialModule } from './materials/material.module.js';
import { ProductCategoryController } from './presentation/http/product-category.controller.js';
import { ProductController } from './presentation/http/product.controller.js';
import { TechnicalFileController } from './presentation/http/technical-file.controller.js';
import { ProcessStepModule } from './processes/process-step.module.js';
import { ProcessRouteModule } from './routes/process-route.module.js';

@Module({
  imports: [AttachmentModule, MaterialModule, ProcessStepModule, ProcessRouteModule],
  controllers: [ProductCategoryController, ProductController, TechnicalFileController],
  providers: [
    ProductService,
    { provide: ProductCategoryRepository, useClass: MysqlProductCategoryRepository },
    { provide: ProductRepository, useClass: MysqlProductRepository },
  ],
  exports: [ProductService, ProcessRouteModule],
})
export class ProductModule {}
