export const defaultKeywordLimit = 100;

// 按 Unicode 码位计数，与 OpenAPI 的 maxLength 一致。
export function textLength(value: string): number {
  return [...value].length;
}
