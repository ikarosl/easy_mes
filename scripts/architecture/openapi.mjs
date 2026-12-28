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

// 仅允许页面直接使用的完整结果。复核入口见 docs/architecture-checks.md。
// 按字段路径核对，避免只比较数量时漏掉同时删减和新增的字段。
const cardFields = `
  productId productCode productName personnelId personnelCode personnelName version id cardNo
  taskId taskNo taskStatus workOrderId workOrderNo unit quantity status currentStepId
  currentStepName currentStepCompleted requiredStepsCompleted abnormalityCount abnormalityLabels
  activeItemMarkCount scrappedItemMarkCount cancelledItemMarkCount remark createdBy createdAt
  voidReason voidedAt voidedBy voidBlockedReason visits
  visits[].productId visits[].productCode visits[].productName visits[].personnelId
  visits[].personnelCode visits[].personnelName visits[].id visits[].cardId visits[].cardNo
  visits[].taskId visits[].taskNo visits[].stepId visits[].stepOrder visits[].stepCode
  visits[].stepName visits[].operatorId visits[].operatorCode visits[].operatorName
  visits[].reportLeaderId visits[].reportLeaderCode visits[].reportLeaderName visits[].arrivedAt
  visits[].arrivedBy visits[].completedAt visits[].completedBy visits[].completionKind
  visits[].inputQuantity visits[].scrapQuantity visits[].reportedQuantity
`
  .trim()
  .split(/\s+/u);
const card = {
  root: 'TrackingCardDetailDto',
  at: '',
  detail: 'TrackingCardDetailDto',
  fields: cardFields,
};
const session = {
  root: 'AuthSessionDto',
  at: 'user',
  detail: 'IdentityUserDto',
  fields: [
    'accessToken',
    'user',
    'user.id',
    'user.username',
    'user.displayName',
    'user.permissions',
  ],
};
const reviewedResults = new Map([
  ['login', session],
  ['refreshSession', session],
  ['createProductionTrackingCard', card],
  ['assignProductionTrackingOperator', card],
  ['completeProductionTrackingVisit', card],
  [
    'scanProductionTrackingCard',
    {
      root: 'TrackingScanResultDto',
      at: 'card',
      detail: card.detail,
      fields: [
        'card',
        'duplicate',
        'createdCard',
        'previousStepPending',
        ...cardFields.map((field) => 'card.' + field),
      ],
    },
  ],
]);

function checkWriteResponse({ id, roots, references, fields }, queries, report) {
  const reviewed = reviewedResults.get(id);
  const isReviewed =
    reviewed &&
    roots.size === 1 &&
    roots.has('#/components/schemas/' + reviewed.root) &&
    fields.size === reviewed.fields.length &&
    reviewed.fields.every((field) => fields.has(field));
  let matched = false;
  for (const [ref, paths] of references) {
    if (!queries.has(ref) && !/DetailDto$/u.test(ref)) continue;
    for (const path of paths) {
      if (isReviewed && path === reviewed.at && ref === '#/components/schemas/' + reviewed.detail) {
        matched = true;
        continue;
      }
      report(
        'error',
        'openapi/action-detail',
        path + ':' + ref,
        `成功响应的${path || '根节点'}返回 ${ref.split('/').at(-1)}，请精简保存结果或复核页面直接使用的依据。`,
      );
    }
  }
  if (reviewed && !matched) {
    report(
      'error',
      'openapi/action-result-changed',
      reviewed.root,
      '已审阅的完整响应发生变化，请核对页面用途，更新或移除对应例外。',
    );
  }
}

function responseShape(document, operation) {
  const fields = new Set();
  const roots = new Set();
  const rows = new Set();
  const references = new Map();
  const active = new Set();
  function walk(schema, path) {
    if (!schema || typeof schema !== 'object') return;
    const ref = schema.$ref;
    // 仅截断当前路径的循环引用，其他位置复用同一 DTO 仍要各自检查。
    if (ref && !active.has(ref)) {
      if (!references.has(ref)) references.set(ref, new Set());
      references.get(ref).add(path);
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
  return { fields, roots, rows, references };
}

export function inspectOpenapi(document) {
  const operations = [];
  const queries = new Set();
  const lists = new Set();
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (!op?.operationId) {
        if (['post', 'put', 'patch', 'delete'].includes(method))
          throw new Error(method + ' ' + path + ' 缺少 operationId');
        continue;
      }
      const id = op.operationId;
      const option =
        method === 'get' &&
        (/(?:Options|Candidates)$/u.test(id) ||
          /[-/](?:options|candidates|assignable)$/u.test(path));
      const shape = responseShape(document, op);
      operations.push({ id, path, method, option, ...shape });
      if (method !== 'get' || option) continue;
      const { roots, rows, fields } = shape;
      for (const ref of [...roots, ...rows]) {
        queries.add(ref);
        if (rows.size || fields.has('items')) lists.add(ref);
      }
    }
  }

  const locations = controllerLocations();
  const findings = [];
  const counts = Object.create(null);
  for (const operation of operations) {
    const { id, path, method, option, roots, rows, fields } = operation;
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
      checkWriteResponse(operation, queries, report);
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
