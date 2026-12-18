import { workspaceRoot } from '@mes/config';
import { toBeijingISOString } from '@mes/utils';
import { Injectable, type LoggerService, type OnApplicationShutdown } from '@nestjs/common';
import { join } from 'node:path';
import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { pino, type Level, type Logger } from 'pino';
import { createStream } from 'rotating-file-stream';
import { exceptionDiagnostic, stackLocations } from '../common/exception-diagnostic.js';

@Injectable()
export class ApiLogger implements LoggerService, OnApplicationShutdown {
  private readonly files: Writable[] = [];
  private output?: Logger;

  private openFile(name: string): Writable {
    const file: Writable = createStream(name, {
      path: process.env.API_LOG_DIR || join(workspaceRoot, 'logs'),
      size: '10M',
      rotate: 4,
      mode: 0o600,
    });
    file.on('error', () => {
      console.error(
        `无法写入 ${name}，请检查日志目录权限和磁盘空间，修复后重启 API。控制台仍会输出日志。`,
      );
    });
    this.files.push(file);
    return file;
  }

  private createOutput(): Logger {
    const level = process.env.NODE_ENV === 'production' ? 'info' : 'debug';
    const streams = pino.multistream([
      { level, stream: process.stdout },
      { level, stream: this.openFile('app.log') },
      { level: 'error', stream: this.openFile('error.log') },
    ]);
    return pino(
      {
        level,
        timestamp: () => `,"time":"${toBeijingISOString(Date.now())}"`,
        formatters: { level: (label) => ({ level: label }) },
      },
      streams,
    );
  }

  private write(level: Level, message: unknown, context?: string, stack?: string): void {
    try {
      // 导出 OpenAPI 时关闭了 Nest 日志，不创建文件。
      const output = (this.output ??= this.createOutput());
      if (context === 'HttpRequest' && message && typeof message === 'object') {
        output[level]({ context, ...message });
      } else if (message instanceof Error || level === 'error' || level === 'fatal') {
        // Nest 异常参数可能带有原始请求、SQL 或凭据。
        const details =
          message instanceof Error
            ? exceptionDiagnostic(message)
            : { stack: stackLocations(stack) };
        output[level]({ context, ...details }, '服务运行异常');
      } else {
        output[level]({ context }, typeof message === 'string' ? message : undefined);
      }
    } catch {
      // 写日志不能中断请求或改变原操作的结果。
    }
  }

  log(message: unknown, context?: string) {
    this.write('info', message, context);
  }
  warn(message: unknown, context?: string) {
    this.write('warn', message, context);
  }
  debug(message: unknown, context?: string) {
    this.write('debug', message, context);
  }
  verbose(message: unknown, context?: string) {
    this.write('trace', message, context);
  }
  error(message: unknown, stack?: string, context?: string) {
    this.write('error', message, context, stack);
  }
  fatal(message: unknown, context?: string) {
    this.write('fatal', message, context);
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled(this.files.map((file) => finished(file.end())));
  }
}
