import 'reflect-metadata';
import { loadWorkspaceEnv, readPort } from '@mes/config';
import { ApiLogger } from './infrastructure/api-logger.js';
import { createApiApp } from './presentation/http/create-api-app.js';
import { mountDevelopmentSwagger } from './presentation/http/openapi-document.js';

loadWorkspaceEnv();
const port = readPort('APP_PORT', 3000);
const host = process.env.APP_HOST || '0.0.0.0';

const app = await createApiApp({ bufferLogs: true });
app.useLogger(app.get(ApiLogger));
mountDevelopmentSwagger(app);
app.enableShutdownHooks();
await app.listen(port, host);
