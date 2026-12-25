import { graphlib, layout } from '@dagrejs/dagre';
import { type Edge, type Node, type XYPosition } from '@xyflow/vue';

export type BoardStep = {
  key: string;
  stepName: string;
  stepCode: string;
  required: boolean;
  remark: string;
  sopFileName?: string | null;
  sopFileVersionNo?: string | null;
};

export type StepNode = Node<BoardStep, 'step'>;
export interface Board {
  nodes: StepNode[];
  edges: Edge[];
}

export const cardWidth = 204;
export const cardHeight = 90;

export function stepNode(data: BoardStep, position: XYPosition): StepNode {
  return {
    id: data.key,
    type: 'step',
    data: { ...data },
    position,
    width: cardWidth,
    height: cardHeight,
  };
}

export function link(source: string, target: string): Edge {
  return { id: source + '>' + target, source, target };
}

export function graphFor({ nodes, edges }: Board, compact = false) {
  const graph = new graphlib.Graph()
    .setGraph(
      compact
        ? { rankdir: 'LR', nodesep: 18, ranksep: 44 }
        : { rankdir: 'TB', nodesep: 60, ranksep: 72 },
    )
    .setDefaultEdgeLabel(() => ({}));
  for (const { id } of nodes)
    graph.setNode(
      id,
      compact ? { width: 146, height: 66 } : { width: cardWidth, height: cardHeight },
    );
  for (const { source, target } of edges) graph.setEdge(source, target);
  return graph;
}

export function arranged(board: Board, compact = false): Board {
  const graph = graphFor(board, compact);
  layout(graph);
  const nodes = board.nodes.map((node) => {
    const { x, y, width, height } = graph.node(node.id);
    return { ...node, width, height, position: { x: x - width / 2, y: y - height / 2 } };
  });
  return { nodes, edges: board.edges };
}

export function inSequence(steps: BoardStep[], compact = false): Board {
  return arranged(
    {
      nodes: steps.map((step) => stepNode(step, { x: 0, y: 0 })),
      edges: steps.slice(1).map((step, i) => link(steps[i].key, step.key)),
    },
    compact,
  );
}

// 示例只在画板中使用，不对应标准工序或生产单据。
export function waveguideExample(): Board {
  const names = ['腔体安装磁钢', '吸收器安装吸收材料', '合装', '调试', '检验'];
  const nodes = names.map((stepName, index) =>
    stepNode(
      { key: 'example-' + index, stepName, stepCode: '', required: index >= 2, remark: '' },
      { x: 0, y: 0 },
    ),
  );
  const join = (a: number, b: number) => link(nodes[a].id, nodes[b].id);
  return arranged({ nodes, edges: [join(0, 2), join(1, 2), join(2, 3), join(3, 4)] });
}

export function connectionError({ nodes, edges }: Board, next: Edge): string {
  if (next.source === next.target) return '不能把工序连到自身。';
  const graph = graphFor({ nodes, edges });
  if (graph.hasEdge(next.source, next.target)) return '这两道工序已经连接。';
  graph.setEdge(next.source, next.target);
  return graphlib.alg.isAcyclic(graph) ? '' : '这样连接会形成循环，请重新选择前后工序。';
}

// 不把画板库用于选择、高亮、拖动和测量的临时状态写入历史或本地草稿。
export function snapshot({ nodes, edges }: Board): string {
  return JSON.stringify({
    nodes: nodes.map(({ data, position }) => ({ data, position })),
    edges: edges.map(({ source, target }) => ({ source, target })),
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStep(data: unknown): data is BoardStep {
  return (
    isObject(data) &&
    typeof data.key === 'string' &&
    /^[\w-]+$/.test(data.key) &&
    typeof data.stepName === 'string' &&
    typeof data.stepCode === 'string' &&
    typeof data.required === 'boolean' &&
    typeof data.remark === 'string' &&
    (data.sopFileName == null || typeof data.sopFileName === 'string') &&
    (data.sopFileVersionNo == null || typeof data.sopFileVersionNo === 'string')
  );
}

export function readBoard(text: string): Board {
  const saved: unknown = JSON.parse(text);
  if (!isObject(saved) || !Array.isArray(saved.nodes) || !Array.isArray(saved.edges))
    throw new Error('无法读取画板。');
  const keys = new Set<string>();
  const nodes = saved.nodes.map(({ data, position }) => {
    if (
      !isStep(data) ||
      keys.has(data.key) ||
      !Number.isFinite(position?.x) ||
      !Number.isFinite(position?.y)
    )
      throw new Error('画板工序无效。');
    keys.add(data.key);
    return stepNode(data, { x: position.x, y: position.y });
  });
  const edges = saved.edges.map(({ source, target }) => {
    if (!keys.has(source) || !keys.has(target)) throw new Error('画板连线无效。');
    return link(source, target);
  });
  const graph = graphFor({ nodes, edges });
  if (graph.edgeCount() !== edges.length || !graphlib.alg.isAcyclic(graph))
    throw new Error('画板连线无效。');
  return { nodes, edges };
}
