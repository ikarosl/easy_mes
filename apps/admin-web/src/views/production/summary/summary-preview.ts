import type { BatchPriceSource } from '@mes/contracts/inventory';

export interface SummaryIssue {
  batch: string;
  orderNo: string;
  quantity: number;
  returns: { orderNo: string; quantity: number }[];
  defaultSource: BatchPriceSource;
  priceInCents: Record<BatchPriceSource, number | null>;
}

export interface SummaryMaterial {
  code: string;
  name: string;
  unit: string;
  demand: number;
  additions?: { date: string; quantity: number; reason: string }[];
  closed: number;
  issues: SummaryIssue[];
}

export interface SummaryTask {
  taskNo: string;
  product: string;
  status: 'doing' | 'completed';
  planned: number;
  steps: { name: string; input: number; scrap: number; tracking: number; auxiliary: number }[];
  outputs: {
    no: string;
    card: string | null;
    quantity: number;
    time: string;
    inboundNo: string | null;
  }[];
  materials: SummaryMaterial[];
  review?: { change: string; confirmedCents: number };
}

export function netIssued(issue: SummaryIssue) {
  return issue.quantity - issue.returns.reduce((sum, row) => sum + row.quantity, 0);
}

// 仅用于开发环境的界面预览，单号与批次均为示例。
export const previewTasks: SummaryTask[] = [
  {
    taskNo: 'SC20261221-101',
    product: '微带环行器',
    status: 'completed',
    planned: 100,
    steps: [
      { name: '备料', input: 100, scrap: 0, tracking: 0, auxiliary: 100 },
      { name: '贴片', input: 100, scrap: 1, tracking: 91, auxiliary: 8 },
      { name: '装配', input: 99, scrap: 1, tracking: 90, auxiliary: 8 },
      { name: '调试', input: 98, scrap: 0, tracking: 90, auxiliary: 8 },
    ],
    outputs: [
      { no: 'CC103', card: null, quantity: 8, time: '2026-12-22 16:35', inboundNo: null },
      {
        no: 'CC102',
        card: 'SC20261221-101-k-2',
        quantity: 40,
        time: '2026-12-22 14:10',
        inboundNo: 'RK20261222-2',
      },
      {
        no: 'CC101',
        card: 'SC20261221-101-k-1',
        quantity: 50,
        time: '2026-12-22 10:20',
        inboundNo: 'RK20261222-1',
      },
    ],
    materials: [
      {
        code: 'CP-001',
        name: '磁片',
        unit: '片',
        demand: 110,
        additions: [
          { date: '2026-12-21 09:20', quantity: 6, reason: '首件调试备用' },
          { date: '2026-12-21 10:45', quantity: 4, reason: '补充贴片工序备用料' },
        ],
        closed: 0,
        issues: [
          {
            batch: 'PC001',
            orderNo: 'LL20261221-1',
            quantity: 60,
            returns: [],
            defaultSource: 'purchase',
            priceInCents: { purchase: 200, manual: 205 },
          },
          {
            batch: 'PC002',
            orderNo: 'LL20261221-2',
            quantity: 50,
            returns: [{ orderNo: 'TL20261222-1', quantity: 10 }],
            defaultSource: 'manual',
            priceInCents: { purchase: 195, manual: 190 },
          },
        ],
      },
      {
        code: 'WK-016',
        name: '外壳',
        unit: '个',
        demand: 100,
        closed: 0,
        issues: [
          {
            batch: 'PC003',
            orderNo: 'LL20261221-1',
            quantity: 100,
            returns: [{ orderNo: 'TL20261222-1', quantity: 2 }],
            defaultSource: 'purchase',
            priceInCents: { purchase: 100, manual: null },
          },
        ],
      },
      {
        code: 'LJ-008',
        name: '连接片',
        unit: '片',
        demand: 200,
        closed: 0,
        issues: [
          {
            batch: 'PC004',
            orderNo: 'LL20261221-1',
            quantity: 200,
            returns: [{ orderNo: 'TL20261222-1', quantity: 4 }],
            defaultSource: 'purchase',
            priceInCents: { purchase: 50, manual: 55 },
          },
        ],
      },
    ],
  },
  {
    taskNo: 'SC20261222-102',
    product: '同轴隔离器',
    status: 'doing',
    planned: 500,
    steps: [
      { name: '备料', input: 300, scrap: 0, tracking: 0, auxiliary: 300 },
      { name: '装配', input: 150, scrap: 2, tracking: 148, auxiliary: 0 },
      { name: '调试', input: 0, scrap: 0, tracking: 0, auxiliary: 0 },
    ],
    outputs: [],
    materials: [
      {
        code: 'CP-002',
        name: '磁片',
        unit: '片',
        demand: 500,
        closed: 0,
        issues: [
          {
            batch: 'PC005',
            orderNo: 'LL20261222-1',
            quantity: 300,
            returns: [],
            defaultSource: 'purchase',
            priceInCents: { purchase: null, manual: 230 },
          },
        ],
      },
      {
        code: 'WK-018',
        name: '外壳',
        unit: '个',
        demand: 330,
        additions: [{ date: '2026-12-22 11:00', quantity: 30, reason: '提前备下一批装配用料' }],
        closed: 30,
        issues: [
          {
            batch: 'PC006',
            orderNo: 'LL20261222-1',
            quantity: 300,
            returns: [],
            defaultSource: 'purchase',
            priceInCents: { purchase: 125, manual: 130 },
          },
        ],
      },
      { code: 'BT-002', name: '标签', unit: '张', demand: 500, closed: 0, issues: [] },
    ],
  },
  {
    taskNo: 'SC20261218-103',
    product: '嵌入式环行器',
    status: 'completed',
    planned: 200,
    steps: [
      { name: '装配', input: 200, scrap: 0, tracking: 200, auxiliary: 0 },
      { name: '调试', input: 200, scrap: 0, tracking: 200, auxiliary: 0 },
    ],
    outputs: [
      {
        no: 'CC100',
        card: 'SC20261218-103-k-2',
        quantity: 100,
        time: '2026-12-20 14:20',
        inboundNo: 'RK20261220-2',
      },
      {
        no: 'CC99',
        card: 'SC20261218-103-k-1',
        quantity: 100,
        time: '2026-12-20 09:50',
        inboundNo: 'RK20261220-1',
      },
    ],
    materials: [
      {
        code: 'CP-001',
        name: '磁片',
        unit: '片',
        demand: 202,
        additions: [{ date: '2026-12-18 08:45', quantity: 2, reason: '补充调试备用料' }],
        closed: 0,
        issues: [
          {
            batch: 'PC007',
            orderNo: 'LL20261218-1',
            quantity: 202,
            returns: [{ orderNo: 'TL20261221-1', quantity: 2 }],
            defaultSource: 'purchase',
            priceInCents: { purchase: 200, manual: 195 },
          },
        ],
      },
      {
        code: 'WK-011',
        name: '外壳',
        unit: '个',
        demand: 200,
        closed: 0,
        issues: [
          {
            batch: 'PC008',
            orderNo: 'LL20261218-1',
            quantity: 200,
            returns: [],
            defaultSource: 'manual',
            priceInCents: { purchase: 95, manual: 100 },
          },
        ],
      },
    ],
    review: { change: '核算后退回 2 片磁片（PC007）', confirmedCents: 60400 },
  },
];
