import { getPool } from '@mes/database';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { ResultSetHeader } from 'mysql2/promise';

const defaultCleanupIntervalMs = 60 * 60 * 1000;
const cleanupBatchSize = 500;

@Injectable()
export class IdempotencyCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(IdempotencyCleanupService.name);
  private timer?: NodeJS.Timeout;
  private pendingCleanup?: Promise<void>;

  onApplicationBootstrap(): void {
    const intervalMs = Number(process.env.IDEMPOTENCY_SWEEP_INTERVAL_MS ?? defaultCleanupIntervalMs);
    if (intervalMs === 0) return;
    // Node 会把超过定时器上限的延迟改为 1 毫秒。
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 0 || intervalMs > 2_147_483_647) {
      this.logger.warn('IDEMPOTENCY_SWEEP_INTERVAL_MS 无效，已暂停过期请求记录清理。');
      return;
    }
    this.timer = setInterval(() => {
      this.pendingCleanup ??= this.removeExpiredResults().finally(() => {
        this.pendingCleanup = undefined;
      });
    }, intervalMs);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.pendingCleanup;
  }

  private async removeExpiredResults(): Promise<void> {
    try {
      const pool = getPool();
      let removed: number;
      do {
        const [result] = await pool.query<ResultSetHeader>(
          `DELETE FROM http_idempotency_records
           WHERE status = 'completed' AND expires_at < NOW()
           ORDER BY expires_at LIMIT ?`,
          [cleanupBatchSize],
        );
        removed = result.affectedRows;
      } while (removed === cleanupBatchSize);
    } catch {
      this.logger.warn('清理过期请求记录失败，下次定时执行会再次尝试。');
    }
  }
}
