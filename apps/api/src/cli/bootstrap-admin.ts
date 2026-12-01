import { loadWorkspaceEnv } from '@mes/config';
import { closePool, DatabaseConfigurationError } from '@mes/database';
import {
  AdministratorInitializationError,
  initializeFirstAdministrator,
} from '../modules/identity/public.js';

loadWorkspaceEnv();

try {
  const userId = await initializeFirstAdministrator({
    username: process.env.ADMIN_USERNAME ?? 'admin',
    displayName: process.env.ADMIN_DISPLAY_NAME ?? '系统管理员',
    password: process.env.ADMIN_PASSWORD,
  });
  console.info(userId === null ? '已有用户，跳过管理员创建。' : '管理员已创建。');
} catch (error) {
  console.error(
    error instanceof AdministratorInitializationError || error instanceof DatabaseConfigurationError
      ? error.message
      : '管理员初始化失败。请检查数据库连接、权限和迁移状态。',
  );
  process.exitCode = 1;
} finally {
  await closePool();
}
