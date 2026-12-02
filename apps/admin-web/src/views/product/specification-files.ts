import type { TechnicalFile } from '../../composables/use-technical-file-actions';

interface SpecificationRecord {
  specificationFileIds: string[];
  specificationFiles: TechnicalFile[];
}

export function specificationFilesFor(record?: SpecificationRecord): TechnicalFile[] {
  if (!record) return [];
  return record.specificationFileIds.map((id) => ({
    id,
    originalName:
      record.specificationFiles.find((file) => file.id === id)?.originalName ??
      `附件 ${id}（资料缺失）`,
  }));
}

export function changedSpecificationFileIds(
  files: TechnicalFile[],
  before: string[] = [],
): string[] | undefined {
  const after = files.map(({ id }) => id);
  if (after.length === before.length && after.every((id) => before.includes(id))) return;
  return after;
}
