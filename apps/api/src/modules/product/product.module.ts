import { Module } from '@nestjs/common';
import { ProductionTrackingRouteSteps } from './routes/infrastructure/production-tracking-route-steps.js';
import { AttachmentModule } from '../attachment/public.js';
import { ProductBomRepository } from './application/ports/product-bom.repository.js';
import {
  ProductCategoryRepository,
  ProductRepository,
} from './application/ports/product.repository.js';
import { ProductService } from './application/product.service.js';
import { ProductBomService } from './application/product-bom.service.js';
import { MysqlProductBomRepository } from './infrastructure/mysql-product-bom.repository.js';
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
    ProductBomService,
    ProductionTrackingRouteSteps,
    { provide: ProductCategoryRepository, useClass: MysqlProductCategoryRepository },
    { provide: ProductRepository, useClass: MysqlProductRepository },
    { provide: ProductBomRepository, useClass: MysqlProductBomRepository },
  ],
  exports: [ProductService, ProductBomService, ProcessRouteModule, ProductionTrackingRouteSteps],
})
export class ProductModule {}
