import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { lintFindings } from './lint.mjs';
import { openapiFindings } from './openapi.mjs';

const baselinePath = 'scripts/architecture/baseline.json';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const { values } = parseArgs({
  options: { staged: { type: 'boolean' }, 'record-review': { type: 'boolean' } },
});

// 脚本和编译器读取工作目录。分批提交时不能把未暂存的实现当成本次检查结果。
function checkStaging() {
  const inputs = [
    'apps/api',
    'packages',
    'apps/admin-web/src/api',
    'scripts',
    'eslint.config.mjs',
    'package.json',
    'pnpm-*.yaml',
    'tsconfig*.json',
    'turbo.json',
    'prettier.config.js',
    '.githooks',
    '.github/workflows/architecture.yml',
  ];
  const relevant = (files) => files.split('\0').filter((path) => path && !path.endsWith('.md'));
  if (!relevant(git('diff', '--cached', '--name-only', '-z', '--', ...inputs)).length) {
    console.log('本次暂存未涉及后端、接口生成或架构检查。');
    return false;
  }
  const pending = relevant(git('ls-files', '-moz', '--exclude-standard', '--', ...inputs));
  if (pending.length)
    throw new Error('下列文件会影响暂存区检查，请分开处理未暂存的改动。\n' + pending.join('\n'));
  return true;
}

function previousBaseline() {
  const ref = process.env.ARCHITECTURE_BASE || 'HEAD';
  if (ref !== 'HEAD' && !/^[a-f0-9]{40}$/iu.test(ref)) throw new Error('无效的基线提交号。');
  if (/^0+$/u.test(ref) || !git('ls-tree', ref, '--', baselinePath).trim()) return;
  return JSON.parse(git('show', ref + ':' + baselinePath));
}

function ordered(entries) {
  return Object.fromEntries(
    Object.keys(entries)
      .sort()
      .map((key) => [key, entries[key]]),
  );
}

async function check() {
  if (values.staged && !checkStaging()) return;
  const saved = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const previous = previousBaseline() ?? saved;
  const lint = await lintFindings();
  const { findings, counts } = await openapiFindings();
  const errors = {};
  const warnings = {};
  let failures = 0;
  let notices = 0;
  for (const item of [...lint, ...findings]) {
    const id = [item.rule, item.file, item.key].join(' | ');
    const blocking = item.level === 'error';
    const bucket = blocking ? errors : warnings;
    const old = blocking ? previous.errors : previous.warnings;
    bucket[id] = (bucket[id] ?? 0) + 1;
    if (bucket[id] <= (old[id] ?? 0)) continue;
    if (blocking) failures++;
    else notices++;
    console.error(
      `[${blocking ? '阻止' : '审阅'}] ${item.file}:${item.line} ${item.rule} ${item.message}`,
    );
  }
  for (const [operation, size] of Object.entries(counts)) {
    const before = previous.fields[operation];
    if (before !== undefined && size - before >= 5) {
      notices++;
      console.warn(`[审阅] ${operation} 成功响应字段路径从 ${before} 增至 ${size}，请核对用途。`);
    }
  }
  console.log(
    `核对了 ${Object.keys(counts).length} 个接口，新增错误 ${failures} 项，审阅提示 ${notices} 项。`,
  );
  if (failures) throw new Error('请修复新增的架构问题。');
  if (values['record-review']) {
    const snapshot = {
      errors: ordered(errors),
      warnings: ordered(warnings),
      fields: ordered(counts),
    };
    writeFileSync(baselinePath, JSON.stringify(snapshot, null, 2) + '\n');
    console.log('已更新核对记录，请审阅基线差异后再提交。');
    return;
  }
  // 已修掉的错误必须同时从允许清单移除，避免以后在原位置重新出现。
  if (JSON.stringify(ordered(errors)) !== JSON.stringify(ordered(saved.errors)))
    throw new Error(
      '实际问题与基线范围不同。请核对改动，再运行 corepack pnpm architecture:check --record-review。',
    );
}

try {
  await check();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
