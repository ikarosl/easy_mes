import { getPool } from '@mes/database';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { ResultSetHeader } from 'mysql2/promise';

const cleanupIntervalMs = 60 * 60 * 1000;
const cleanupBatchSize = 500;

@Injectable()
export class IdempotencyCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(IdempotencyCleanupService.name);
  private timer?: NodeJS.Timeout;
  private pendingCleanup?: Promise<void>;

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.pendingCleanup ??= this.removeExpiredResults().finally(() => {
        this.pendingCleanup = undefined;
      });
    }, cleanupIntervalMs);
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
