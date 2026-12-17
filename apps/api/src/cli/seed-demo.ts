import { loadWorkspaceEnv } from '@mes/config';
import { closePool, DatabaseConfigurationError } from '@mes/database';
import {
  AdministratorInitializationError,
  readEnabledInitialAdministratorId,
} from '../modules/identity/public.js';
import { CatalogDemoSeedError, seedDemoCatalog } from '../modules/product/public.js';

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
  const { productCode, created } = await seedDemoCatalog(readEnabledInitialAdministratorId);
  console.info(
    created
      ? `已创建演示成品 ${productCode}、配套物料和物料清单。`
      : `演示成品 ${productCode} 已加载，保留现有资料和物料清单。`,
  );
} catch (error) {
  console.error(
    error instanceof DemoSeedSettingsError ||
      error instanceof CatalogDemoSeedError ||
      error instanceof AdministratorInitializationError ||
      error instanceof DatabaseConfigurationError
      ? error.message
      : '演示数据初始化失败。请核对数据库连接、权限和迁移状态。',
  );
  process.exitCode = 1;
} finally {
  await closePool();
}
