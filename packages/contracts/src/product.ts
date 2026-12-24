import { defaultKeywordLimit } from './text.js';

export const productMaxLength = {
  categoryCode: 32,
  categoryName: 50,
  categoryCodeQuery: 64,
  categoryNameQuery: 100,
  itemCode: 50,
  productName: 50,
  unit: 20,
  specValues: 100,
  remark: 200,
  keyword: defaultKeywordLimit,
} as const;

export const processStepMaxLength = { code: 32, name: 50, description: 255, remark: 200 } as const;

export const processRouteMaxLength = {
  code: 32,
  name: 64,
  remark: 200,
  keyword: productMaxLength.keyword,
} as const;
