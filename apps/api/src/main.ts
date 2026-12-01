import 'reflect-metadata';
import { loadWorkspaceEnv, readPort } from '@mes/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

loadWorkspaceEnv();
const port = readPort('APP_PORT', 3000);

const app = await NestFactory.create(AppModule);
app.setGlobalPrefix('api');
app.enableShutdownHooks();
await app.listen(port, '0.0.0.0');
