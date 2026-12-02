export type {
  WorkOrderProductOption,
  WorkOrderProductOptionFilter,
  WorkOrderProductOptionPage,
} from './application/ports/product.repository.js';
export { ProductService } from './application/product.service.js';
export {
  productCategoryPermissions,
  productPermissions,
  technicalFilePermissions,
} from './domain/product.js';
export {
  DemoProductSeedError,
  ensureDemoProduct,
} from './infrastructure/mysql-seed-demo-products.js';
export { ProductModule } from './product.module.js';
export { CatalogDemoSeedError } from './infrastructure/mysql-seed-demo-catalog.js';
export { seedDemoRoute } from './infrastructure/mysql-seed-demo-route.js';
export {
  DemoMaterialSeedError,
  seedDemoMaterial,
} from './infrastructure/mysql-seed-demo-materials.js';
