import { loadWorkspaceEnv } from '@mes/config';
import { closePool, DatabaseConfigurationError } from '@mes/database';
import {
  AdministratorInitializationError,
  readEnabledInitialAdministratorId,
} from '../modules/identity/public.js';
import {
  CatalogDemoSeedError,
  DemoProductSeedError,
  seedDemoMaterial,
  seedDemoRoute,
} from '../modules/product/public.js';
import {
  DemoWorkOrderSeedError,
  seedDemoTask,
  seedDemoWorkOrders,
} from '../modules/production/public.js';

class DemoSeedSettingsError extends Error {}

loadWorkspaceEnv();

try {
  if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
    throw new DemoSeedSettingsError('生产环境禁止加载演示数据。');
  }
  if (process.env.ALLOW_DEMO_SEED !== '1') {
    throw new DemoSeedSettingsError(
      '请核对数据库是开发或测试库，再设置 ALLOW_DEMO_SEED=1 加载演示数据。',
    );
  }
  const material = await seedDemoMaterial(readEnabledInitialAdministratorId);
  console.info(
    `${material.created ? '已新建' : '已有'}演示物料 ${material.materialCode}，版本 ${material.variantCodes.join('、')}。`,
  );
  const { created, existing, linked } = await seedDemoWorkOrders(readEnabledInitialAdministratorId);
  console.info(`新建演示工单 ${created} 张，已有 ${existing} 张，其中本次补选成品 ${linked} 张。`);
  const routeCreated = await seedDemoRoute(readEnabledInitialAdministratorId);
  console.info(`${routeCreated ? '已新建' : '已有'}演示装配路线 DEMO-ASSEMBLY。`);
  const taskNo = await seedDemoTask(readEnabledInitialAdministratorId);
  console.info(`演示生产任务 ${taskNo}。`);
} catch (error) {
  console.error(
    error instanceof DemoSeedSettingsError ||
      error instanceof CatalogDemoSeedError ||
      error instanceof DemoWorkOrderSeedError ||
      error instanceof DemoProductSeedError ||
      error instanceof AdministratorInitializationError ||
      error instanceof DatabaseConfigurationError
      ? error.message
      : '演示数据初始化失败。请核对数据库连接、权限和迁移状态。',
  );
  process.exitCode = 1;
} finally {
  await closePool();
}
