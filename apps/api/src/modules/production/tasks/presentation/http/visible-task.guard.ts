import { UseGuards, type ExecutionContext, type CanActivate } from '@nestjs/common';
import type { ApiRequest } from '../../../../../common/http/request-context.middleware.js';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { readTaskAccess } from '../../infrastructure/task-access.js';
import { requireTaskAccess } from '../../domain/task-access.js';

class VisibleTaskGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const { params, principal } = context
      .switchToHttp()
      .getRequest<ApiRequest & { params: { id?: string } }>();
    if (!principal) return false;
    // 没有任务 ID 的列表由查询在分页前过滤。无效 ID 交给参数校验。
    if (isDatabaseId(params.id)) requireTaskAccess(await readTaskAccess(params.id), principal);
    return true;
  }
}
export const RequireVisibleTask = () => UseGuards(VisibleTaskGuard);
