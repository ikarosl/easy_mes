import { BadRequestException, type NestApplicationOptions, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../app.module.js';
import { requestContextMiddleware } from '../../common/http/request-context.middleware.js';
import { ApiExceptionFilter } from './api-exception.filter.js';

export async function createApiApp(options?: NestApplicationOptions): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { ...options, bodyParser: false });
  app.setGlobalPrefix('api');
  app.use(requestContextMiddleware);
  app.useBodyParser('json', { limit: 20 * 1024 * 1024 });
  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    exceptionFactory: () => new BadRequestException(),
  }));
  app.useGlobalFilters(new ApiExceptionFilter(app.get(HttpAdapterHost)));
  return app;
}
