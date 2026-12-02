import { loadWorkspaceEnv } from '@mes/config';
import { closePool, DatabaseConfigurationError } from '@mes/database';
import {
  AdministratorInitializationError,
  readEnabledInitialAdministratorId,
} from '../modules/identity/public.js';
import { DemoWorkOrderSeedError, seedDemoWorkOrders } from '../modules/production/public.js';
import { DemoProductSeedError } from '../modules/product/public.js';

loadWorkspaceEnv();

try {
  if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
    throw new DemoWorkOrderSeedError('生产环境禁止加载演示工单。');
  }
  if (process.env.ALLOW_DEMO_SEED !== '1') {
    throw new DemoWorkOrderSeedError(
      '请核对数据库是开发或测试库，再设置 ALLOW_DEMO_SEED=1 加载演示工单。',
    );
  }
  const { created, existing, linked } = await seedDemoWorkOrders(readEnabledInitialAdministratorId);
  console.info(`新建演示工单 ${created} 张，已有 ${existing} 张，其中本次补选成品 ${linked} 张。`);
} catch (error) {
  console.error(
    error instanceof DemoWorkOrderSeedError ||
      error instanceof DemoProductSeedError ||
      error instanceof AdministratorInitializationError ||
      error instanceof DatabaseConfigurationError
      ? error.message
      : '演示工单初始化失败。请核对数据库连接、权限和迁移状态。',
  );
  process.exitCode = 1;
} finally {
  await closePool();
}
