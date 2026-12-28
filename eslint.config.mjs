import path from 'node:path';
import parser from '@typescript-eslint/parser';

const moduleName = (file) => /^apps\/api\/src\/modules\/([^/]+)\//u.exec(file)?.[1];
const publicEntry = /\/public(?:-permissions)?(?:\.ts)?$/u;
const domainPackages =
  /^(?:@mes\/database|mysql2?|node:sqlite|@nestjs|express|fastify|axios|(?:node:)?(?:https?|http2))(?:\/|$)/u;
const domainPaths =
  /^(?:packages\/database|apps\/api\/src\/(?:common\/http|modules\/.+\/(?:infrastructure|presentation)))(?:\/|$)/u;

function imports(file, check) {
  function visit(node) {
    const source = node.source ?? node.expression ?? node.arguments?.[0];
    const specifier =
      source?.type === 'TemplateLiteral' && source.expressions.length === 0
        ? source.quasis[0].value.cooked
        : source?.value;
    if (typeof specifier !== 'string') return;
    const target = specifier.startsWith('.')
      ? path.posix.join(path.posix.dirname(file), specifier).replace(/\.js$/u, '.ts')
      : specifier;
    check(source, target);
  }
  return {
    ImportDeclaration: visit,
    ExportNamedDeclaration: visit,
    ExportAllDeclaration: visit,
    ImportExpression: visit,
    TSImportType: visit,
    TSExternalModuleReference: visit,
    'CallExpression[callee.name="require"]': visit,
  };
}

function moduleBoundary(file, report) {
  const owner = moduleName(file);
  if (!owner) return {};
  return imports(file, (node, target) => {
    const other = moduleName(target);
    if (other && owner !== other && !publicEntry.test(target))
      report(node, target, `跨模块导入了 ${target}，请改用 ${other} 的公开入口。`);
  });
}

function domainDependency(file, report) {
  if (!file.includes('/domain/')) return {};
  return imports(file, (node, target) => {
    if (domainPackages.test(target) || domainPaths.test(target))
      report(node, target, `领域层不能依赖 ${target}，请将数据库或 HTTP 操作移到对应层。`);
  });
}

function inLoop(node) {
  for (let parent = node.parent; parent; node = parent, parent = node.parent) {
    // for (const row of await db.query(...)) 的数据源只执行一次，仍需检查外层循环。
    if (
      /^(?:For(?:Of|In)?|DoWhile|While)Statement$/u.test(parent.type) &&
      (parent.body === node || parent.test === node || parent.update === node)
    )
      return true;
    if (
      parent.type === 'CallExpression' &&
      parent.arguments[0] === node &&
      ['map', 'flatMap', 'forEach', 'reduce', 'filter'].includes(parent.callee.property?.name)
    )
      return true;
  }
  return false;
}

function sqlInLoop(file, report) {
  return {
    CallExpression(node) {
      const { object, property } = node.callee;
      if (!['execute', 'query'].includes(property?.name)) return;
      const name = object.name ?? object.property?.name ?? object.callee?.name;
      if (
        !['db', 'pool', 'connection', 'conn', 'tx', 'executor', 'getPool'].includes(name) ||
        !inLoop(node)
      )
        return;
      let scope = node.parent;
      while (scope && !scope.id?.name && !scope.key?.name) scope = scope.parent;
      const key = `${scope?.id?.name ?? scope?.key?.name ?? 'module'}.${name}.${property.name}`;
      report(node, key, '循环内执行 SQL，请核对能否批量查询，或是否需要逐行加锁、写入和审计。');
    },
  };
}

export const apiFiles = 'apps/api/src/**/*.ts';

// 命令行和增量检查共用规则。基线按语义标识比较，不依赖行号和中文提示。
export function architectureConfig(onFinding) {
  const rules = {};
  const levels = {};
  function register(name, level, visit) {
    const rule = `mes/${name}`;
    levels[rule] = level === 'warning' ? 'warn' : 'error';
    rules[name] = {
      meta: { schema: [] },
      create(context) {
        const file = path.relative(context.cwd, context.filename).split(path.sep).join('/');
        return visit(file, (node, key, message) => {
          context.report({ node, message });
          onFinding?.({ rule, level, file, line: node.loc.start.line, key, message });
        });
      },
    };
  }
  register('module-boundary', 'error', moduleBoundary);
  register('domain-dependency', 'error', domainDependency);
  register('sql-in-loop', 'warning', sqlInLoop);
  return [
    {
      files: [apiFiles],
      languageOptions: { parser },
      linterOptions: { noInlineConfig: true },
      plugins: { mes: { rules } },
      rules: levels,
    },
  ];
}

export default architectureConfig();
