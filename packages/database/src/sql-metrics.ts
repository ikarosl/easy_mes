import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolConnection } from 'mysql2/promise';

interface SqlMetrics {
  sqlCount: number;
  sqlDurationMs: number;
}

const scope = new AsyncLocalStorage<SqlMetrics>();

export function withSqlMetrics<T>(metrics: SqlMetrics, work: () => T): T {
  return scope.run(metrics, work);
}

function observeQueries(target: Pool | PoolConnection): void {
  for (const method of ['query', 'execute'] as const) {
    const run = target[method].bind(target) as (...args: unknown[]) => Promise<unknown>;
    const measured = async (...args: unknown[]) => {
      const metrics = scope.getStore();
      if (!metrics) return run(...args);
      const startedAt = performance.now();
      try {
        return await run(...args);
      } finally {
        metrics.sqlCount++;
        metrics.sqlDurationMs += performance.now() - startedAt;
      }
    };
    target[method] = measured as typeof target.query & typeof target.execute;
  }
}

export function observePool(pool: Pool): void {
  // 只在 Promise 接口计数。池的直接查询走底层连接，每次显式取连接则得到新的 Promise 包装。
  observeQueries(pool);
  const acquire = pool.getConnection.bind(pool);
  pool.getConnection = async () => {
    const connection = await acquire();
    observeQueries(connection);
    return connection;
  };
}
