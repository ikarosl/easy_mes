import 'reflect-metadata';
import { loadWorkspaceEnv } from '@mes/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createApiApp } from '../presentation/http/create-api-app.js';
import { buildApiDocument } from '../presentation/http/openapi-document.js';

const { values } = parseArgs({ options: { output: { type: 'string' } } });
if (!values.output) throw new Error('使用 --output 指定 OpenAPI 输出文件路径');

loadWorkspaceEnv();
const output = resolve(values.output);
const app = await createApiApp({ logger: false, abortOnError: false });
try {
  const document = buildApiDocument(app);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(document, null, 2) + '\n', 'utf8');
} finally {
  await app.close();
}
