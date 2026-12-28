import { globSync, readFileSync } from 'node:fs';
import { generateOpenapi } from '../generate-openapi.mjs';

const storageFields = new Set(['storageProvider', 'bucket', 'objectKey', 'checksumSha256']);

function controllerLocations() {
  const locations = new Map();
  for (const file of globSync('apps/api/src/**/*.controller.ts')) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      const id = line.match(/\boperationId:\s*['"]([^'"]+)['"]/u)?.[1];
      if (id) locations.set(id, { file: file.replaceAll('\\', '/'), line: index + 1 });
    });
  }
  return locations;
}

function resolveRef(document, ref) {
  if (!ref.startsWith('#/')) throw new Error(`只支持当前 OpenAPI 文档内的引用 ${ref}`);
  const target = ref
    .slice(2)
    .split('/')
    .reduce((value, key) => value?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], document);
  if (!target) throw new Error(`缺少 OpenAPI 定义 ${ref}`);
  return target;
}

function responseShape(document, operation) {
  const fields = new Set();
  const roots = new Set();
  const rows = new Set();
  const active = new Set();
  function walk(schema, path) {
    if (!schema || typeof schema !== 'object') return;
    const ref = schema.$ref;
    // 仅截断当前路径的循环引用，其他位置复用同一 DTO 仍要各自检查。
    if (ref && !active.has(ref)) {
      if (!path) roots.add(ref);
      if (path === '[]' || path === 'items[]') rows.add(ref);
      active.add(ref);
      walk(resolveRef(document, ref), path);
      active.delete(ref);
    }
    for (const [property, child] of Object.entries(schema.properties ?? {})) {
      const field = path ? path + '.' + property : property;
      fields.add(field);
      walk(child, field);
    }
    for (const key of ['allOf', 'anyOf', 'oneOf']) {
      for (const child of schema[key] ?? []) walk(child, path);
    }
    walk(schema.items, path + '[]');
    walk(schema.additionalProperties, path + '.*');
  }
  for (const [status, response] of Object.entries(operation.responses)) {
    if (!status.startsWith('2')) continue;
    const success = response.$ref ? resolveRef(document, response.$ref) : response;
    for (const media of Object.values(success.content ?? {})) walk(media.schema, '');
  }
  return { fields, roots, rows };
}

export function inspectOpenapi(document) {
  const operations = [];
  const details = new Set();
  const lists = new Set();
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (!op?.operationId) continue;
      const id = op.operationId;
      const option =
        method === 'get' &&
        (/(?:Options|Candidates)$/u.test(id) ||
          /[-/](?:options|candidates|assignable)$/u.test(path));
      const { roots, rows, fields } = responseShape(document, op);
      operations.push({ id, path, method, option, roots, rows, fields });
      if (method !== 'get' || option) continue;
      if (rows.size || fields.has('items')) {
        for (const ref of [...roots, ...rows]) lists.add(ref);
      } else {
        for (const ref of roots) details.add(ref);
      }
    }
  }

  const locations = controllerLocations();
  const findings = [];
  const counts = Object.create(null);
  for (const { id, path, method, option, roots, rows, fields } of operations) {
    if (Object.hasOwn(counts, id)) throw new Error(`OpenAPI 中的 operationId 重复 ${id}`);
    counts[id] = fields.size;
    const location = locations.get(id) ?? {
      file: 'apps/admin-web/src/api/generated/api.schemas.ts',
      line: 1,
    };
    function report(level, rule, key, message) {
      findings.push({ ...location, level, rule, key: id + ':' + key, message: id + ' ' + message });
    }
    if (!/^\/api\/(?:attachments|product\/technical-files)(?:\/|$)/u.test(path)) {
      for (const field of fields) {
        if (storageFields.has(field.split('.').at(-1)))
          report('error', 'openapi/storage-field', field, `业务响应包含附件内部字段 ${field}`);
      }
    }
    if (['post', 'put', 'patch', 'delete'].includes(method)) {
      const detail = [...roots].find((ref) => details.has(ref) || /DetailDto$/u.test(ref));
      if (detail)
        report(
          'warning',
          'openapi/action-detail',
          detail,
          `保存后返回 ${detail.split('/').at(-1)}，请核对是否省去了详情查询。`,
        );
    }
    if (option) {
      const shared = [...roots, ...rows].find((ref) => lists.has(ref));
      if (shared)
        report(
          'warning',
          'openapi/options-list',
          shared,
          `候选与列表共用 ${shared.split('/').at(-1)}，请核对候选是否需要这些数据。`,
        );
    }
  }
  return { findings, counts };
}

export async function openapiFindings() {
  return inspectOpenapi(await generateOpenapi({ check: true }));
}
