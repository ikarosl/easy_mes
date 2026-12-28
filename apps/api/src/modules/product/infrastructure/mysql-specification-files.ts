import type { AttachmentService, TechnicalFileName } from '../../attachment/public.js';
import {
  isSpecificationFileIds,
  sortSpecificationFileIds,
} from '../domain/product-specification-files.js';

const specificationMetadataBatchSize = 1000;

export function readSpecificationFileIds(value: unknown): string[] {
  const ids: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (ids === null) return [];
  if (!isSpecificationFileIds(ids)) throw new Error('规格书的存储数据不合法');
  return sortSpecificationFileIds(ids);
}

export async function includeSpecificationFiles<Item extends { specificationFileIds: string[] }>(
  attachments: AttachmentService,
  items: Item[],
): Promise<(Item & { specificationFiles: TechnicalFileName[] })[]> {
  const ids = [...new Set(items.flatMap((item) => item.specificationFileIds))];
  const byId = new Map<string, TechnicalFileName>();
  // 分批读取避免超出数据库参数上限。
  for (let start = 0; start < ids.length; start += specificationMetadataBatchSize) {
    const files = await attachments.getTechnicalFileNames(
      ids.slice(start, start + specificationMetadataBatchSize),
      'specification',
    );
    for (const file of files) byId.set(file.id, file);
  }
  return items.map((item) => ({
    ...item,
    specificationFiles: item.specificationFileIds.flatMap((id) => {
      const file = byId.get(id);
      return file ? [file] : [];
    }),
  }));
}
