import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from 'orval';

const root = fileURLToPath(new URL('../', import.meta.url));
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('请从仓库根运行 corepack pnpm openapi:generate。');

function run(...args) {
  execFileSync(process.execPath, [pnpm, ...args], { cwd: root, stdio: 'inherit' });
}

const api = join(root, 'apps/admin-web/src/api');
const target = join(api, 'generated');
const temp = join(root, 'temp');
mkdirSync(temp, { recursive: true });
const work = mkdtempSync(join(temp, 'openapi-'));
const schema = join(work, 'openapi.json');
const staged = join(work, 'generated');
const mutator = join(work, 'fetch-json.ts');
const previous = join(work, 'previous');
let published = false;

try {
  run('--filter', '@mes/api', 'build');
  run('--filter', '@mes/api', 'openapi:export', '--output', schema);
  // 暂存目录沿用发布目录的相对导入路径。
  copyFileSync(join(api, 'fetch-json.ts'), mutator);
  await generate(
    {
      input: schema,
      output: {
        target: join(staged, 'api.ts'),
        mode: 'tags',
        client: 'fetch',
        indexFiles: false,
        urlEncodeParameters: true,
        override: {
          mutator: { path: mutator, name: 'fetchJson' },
          fetch: {
            includeHttpResponseReturnType: true,
            forceSuccessResponse: false,
          },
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
