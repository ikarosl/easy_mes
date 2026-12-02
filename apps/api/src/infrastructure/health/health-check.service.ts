import { readDatabaseConfig } from '@mes/database';
import { Injectable } from '@nestjs/common';
import { createConnection } from 'mysql2';
import { Socket } from 'node:net';
import { AttachmentBucketProbe } from '../../modules/attachment/public.js';

const readinessTimeoutMs = 3_000;

export interface HealthDependency {
  status: 'up' | 'down';
}

export interface HealthCheckResult {
  status: 'ok' | 'degraded';
  database: HealthDependency;
  objectStorage: HealthDependency;
}

@Injectable()
export class HealthCheckService {
  private pendingCheck?: Promise<HealthCheckResult>;

  constructor(private readonly attachmentBucket: AttachmentBucketProbe) {}

  check(): Promise<HealthCheckResult> {
    this.pendingCheck ??= this.checkDependencies().finally(() => {
      this.pendingCheck = undefined;
    });
    return this.pendingCheck;
  }

  private async checkDependencies(): Promise<HealthCheckResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), readinessTimeoutMs);
    try {
      const [database, objectStorage] = await Promise.all([
        this.checkDatabase(controller.signal),
        this.checkObjectStorage(controller.signal),
      ]);
      return {
        status: database.status === 'up' && objectStorage.status === 'up' ? 'ok' : 'degraded',
        database,
        objectStorage,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async checkDatabase(signal: AbortSignal): Promise<HealthDependency> {
    const socket = new Socket();
    try {
      const { database, connectionOptions } = readDatabaseConfig();
      const connection = createConnection({
        ...connectionOptions,
        database,
        stream: socket,
        connectTimeout: 0,
      });
      return await new Promise<HealthDependency>((resolve) => {
        const finish = (status: HealthDependency['status']) => {
          signal.removeEventListener('abort', unavailable);
          resolve({ status });
        };
        const unavailable = () => finish('down');
        signal.addEventListener('abort', unavailable, { once: true });
        connection.on('error', unavailable);
        connection.query('SELECT 1', (error) => {
          if (!error) connection.end();
          finish(error ? 'down' : 'up');
        });
        socket.connect({ host: connectionOptions.host, port: connectionOptions.port });
      });
    } catch {
      return { status: 'down' };
    } finally {
      // 直接关闭 Socket，涵盖对端在握手或查询阶段挂起的情况。
      socket.destroy();
    }
  }

  private async checkObjectStorage(signal: AbortSignal): Promise<HealthDependency> {
    try {
      await this.attachmentBucket.checkBucket(signal);
      return { status: 'up' };
    } catch {
      return { status: 'down' };
    }
  }
}
