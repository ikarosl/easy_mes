import { Module } from '@nestjs/common';
import {
  ProductCategoryRepository,
  ProductRepository,
} from './application/ports/product.repository.js';
import { ProductService } from './application/product.service.js';
import { MysqlProductCategoryRepository } from './infrastructure/mysql-product-category.repository.js';
import { MysqlProductRepository } from './infrastructure/mysql-product.repository.js';
import { ProductCategoryController } from './presentation/http/product-category.controller.js';
import { ProductController } from './presentation/http/product.controller.js';

@Module({
  controllers: [ProductCategoryController, ProductController],
  providers: [
    ProductService,
    { provide: ProductCategoryRepository, useClass: MysqlProductCategoryRepository },
    { provide: ProductRepository, useClass: MysqlProductRepository },
  ],
  exports: [ProductService],
})
export class ProductModule {}
