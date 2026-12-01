import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from 'orval';

const root = fileURLToPath(new URL('../', import.meta.url));
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('请从仓库根运行 corepack pnpm openapi:generate。');

function run(...args) {
  execFileSync(process.execPath, [pnpm, ...args], { cwd: root, stdio: 'inherit' });
}

function publicRequestOptions(document) {
  const options = [];
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path)) {
      if (!operation?.operationId) continue;
      const security = operation.security ?? document.security ?? [];
      if (!security.some((requirement) => Object.hasOwn(requirement, 'bearer'))) {
        options.push([operation.operationId, { requestOptions: { skipAuth: true } }]);
      }
    }
  }
  return Object.fromEntries(options);
}

const api = join(root, 'apps/admin-web/src/api');
const target = join(api, 'generated');
const temp = join(root, 'temp');
mkdirSync(temp, { recursive: true });
const work = mkdtempSync(join(temp, 'openapi-'));
const schema = join(work, 'openapi.json');
const staged = join(work, 'generated');
const mutator = join(work, 'http.ts');
const previous = join(work, 'previous');
let published = false;

try {
  run('--filter', '@mes/api', 'build');
  run('--filter', '@mes/api', 'openapi:export', '--output', schema);
  // 暂存目录沿用发布目录的相对导入路径。
  copyFileSync(join(api, 'http.ts'), mutator);
  const document = JSON.parse(readFileSync(schema, 'utf8'));
  await generate(
    {
      input: schema,
      output: {
        target: join(staged, 'api.ts'),
        mode: 'tags',
        client: 'axios-functions',
        indexFiles: false,
        urlEncodeParameters: true,
        override: {
          mutator: { path: mutator, name: 'apiRequest' },
          operations: publicRequestOptions(document),
        },
      },
    },
    root,
    { throwOnError: true },
  );

  // 从暂存目录执行，避免命中根目录对 temp/ 的忽略规则。
  const prettier = fileURLToPath(import.meta.resolve('prettier/bin/prettier.cjs'));
  execFileSync(
    process.execPath,
    [prettier, '--config', join(root, 'prettier.config.js'), '--write', staged],
    { cwd: work, stdio: 'inherit' },
  );

  const hadPrevious = existsSync(target);
  if (hadPrevious) renameSync(target, previous);
  try {
    renameSync(staged, target);
  } catch (error) {
    if (hadPrevious) {
      try {
        renameSync(previous, target);
      } catch (restoreError) {
        throw new AggregateError(
          [error, restoreError],
          `恢复原生成结果失败，原目录保留于 ${previous}。`,
        );
      }
    }
    throw error;
  }
  published = true;
} finally {
  if (published || !existsSync(previous)) rmSync(work, { recursive: true, force: true });
}
