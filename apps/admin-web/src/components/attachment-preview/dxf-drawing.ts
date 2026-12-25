import type {
  IArcEntity,
  ICircleEntity,
  IDimensionEntity,
  IDxf,
  IEntity,
  IInsertEntity,
  ILineEntity,
  ILwpolylineEntity,
  IMtextEntity,
  IPoint,
  IPolylineEntity,
  ISolidEntity,
  ITextEntity,
} from 'dxf-parser';
import { readDxfText } from './dxf-text';

interface Label {
  transform: string;
  anchor: string;
  lines: string[];
  offset: number;
}

interface DrawingGroup {
  transform: string;
  lines: string;
  solids: string;
  labels: Label[];
}

export interface DxfDrawing {
  groups: DrawingGroup[];
  incomplete: boolean;
}

export class PreviewError extends Error {}

const tooComplex = '图纸过于复杂，无法预览。请用 CAD 打开原图或请技术负责人提供 PDF。';

function checked(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error();
  return value;
}

function xy(point: IPoint): string {
  return `${checked(point.x)} ${checked(point.y)}`;
}

// DXF 的凸度是弧段圆心角的四分之一的正切，正负决定弧线方向。
function polyline(vertices: (IPoint & { bulge?: number })[], closed: boolean): string {
  if (vertices.length < 2) return '';
  let path = 'M' + xy(vertices[0]);
  for (let i = 1; i < vertices.length + Number(closed); i++) {
    const from = vertices[i - 1];
    const to = vertices[i % vertices.length];
    const bulge = checked(from.bulge ?? 0);
    if (bulge === 0) {
      path += 'L' + xy(to);
    } else {
      const chord = Math.hypot(to.x - from.x, to.y - from.y);
      const radius = checked((chord * Math.abs(bulge + 1 / bulge)) / 4);
      path += `A${radius} ${radius} 0 ${Number(Math.abs(bulge) > 1)} ${Number(bulge > 0)} ${xy(to)}`;
    }
  }
  return path;
}

function circularPath(entity: ICircleEntity | IArcEntity): string {
  const { center, radius } = entity;
  if (checked(radius) <= 0) return '';
  const at = (angle: number) =>
    `${checked(center.x + radius * Math.cos(angle))} ${checked(center.y + radius * Math.sin(angle))}`;
  const arc = `A${radius} ${radius} 0 `;
  if (entity.type === 'CIRCLE') {
    return `M${at(0)}${arc}0 1 ${at(Math.PI)}${arc}0 1 ${at(0)}`;
  }
  const sweep = (entity.endAngle - entity.startAngle + 2 * Math.PI) % (2 * Math.PI);
  return `M${at(entity.startAngle)}${arc}${Number(sweep > Math.PI)} 1 ${at(entity.endAngle)}`;
}

function labelOf(entity: ITextEntity | IMtextEntity): Label | null {
  if (!entity.text || entity.text.length > 2048) return null;
  const lines = readDxfText(entity.text, entity.type === 'MTEXT');
  if (!lines || lines.length > 50) return null;
  let point, height, column, offset;
  let rotation = entity.rotation ?? 0;
  let width = 1;
  if ('position' in entity) {
    const index = (entity.attachmentPoint ?? 1) - 1;
    column = index % 3;
    offset = 0.85 - (Math.floor(index / 3) * (1 + (lines.length - 1) * 1.3)) / 2;
    point = entity.position;
    height = entity.height;
    const direction = entity.directionVector;
    if (direction) rotation = (Math.atan2(direction.y, direction.x) * 180) / Math.PI;
  } else {
    column = entity.halign ?? 0;
    offset = [0, 0, 0.35, 0.85][entity.valign ?? 0];
    point = (column || entity.valign) && entity.endPoint ? entity.endPoint : entity.startPoint;
    height = entity.textHeight;
    width = entity.xScale ?? 1;
  }
  const anchor = ['start', 'middle', 'end'][column];
  if (!anchor || !point || !(height > 0) || !(width > 0)) return null;
  // 以 1 为字号，在文字原点翻转 Y 轴，抵消整张图的坐标翻转。
  return {
    transform: `translate(${xy(point)}) rotate(${checked(rotation)}) scale(${checked(height * width)} ${checked(-height)})`,
    anchor,
    lines,
    offset: checked(offset),
  };
}

/** 只生成数值路径和纯文字，不把图纸内容当 SVG 标记或外部资源地址。 */
export function makeDrawing(dxf: IDxf, incomplete: boolean): DxfDrawing {
  const drawing: DxfDrawing = { groups: [], incomplete };
  let remaining = 80_000;
  let labelsLeft = 1500;
  let groupsLeft = 1500;

  function draw(entities: IEntity[], transform = '', depth = 0) {
    if (--groupsLeft < 0 || depth > 12) throw new PreviewError(tooComplex);
    const group: DrawingGroup = { transform, lines: '', solids: '', labels: [] };
    for (const entity of entities) {
      if (--remaining < 0) throw new PreviewError(tooComplex);
      const layer = dxf.tables?.layer?.layers?.[entity.layer];
      if (entity.visible === false || layer?.visible === false || layer?.frozen) continue;
      if (entity.inPaperSpace) {
        drawing.incomplete = true;
        continue;
      }
      switch (entity.type) {
        case 'LINE':
        case 'LWPOLYLINE':
        case 'POLYLINE': {
          const line = entity as ILineEntity | ILwpolylineEntity | IPolylineEntity;
          if (
            'is3dPolyline' in line &&
            (line.is3dPolyline ||
              line.is3dPolygonMesh ||
              line.isPolyfaceMesh ||
              line.includesCurveFitVertices ||
              line.includesSplineFitVertices)
          ) {
            drawing.incomplete = true;
            break;
          }
          remaining -= line.vertices.length;
          if (remaining < 0) throw new PreviewError(tooComplex);
          group.lines += polyline(line.vertices, 'shape' in line && !!line.shape);
          break;
        }
        case 'ARC':
        case 'CIRCLE':
          group.lines += circularPath(entity as ICircleEntity | IArcEntity);
          break;
        case 'SOLID': {
          const [a, b, c, d] = (entity as ISolidEntity).points;
          group.solids += `M${xy(a)}L${xy(b)}L${xy(d ?? c)}L${xy(c)}Z`;
          break;
        }
        case 'TEXT':
        case 'MTEXT': {
          const label = labelOf(entity as ITextEntity | IMtextEntity);
          if (!label) {
            drawing.incomplete = true;
            break;
          }
          labelsLeft -= label.lines.length;
          if (labelsLeft < 0) throw new PreviewError(tooComplex);
          group.labels.push(label);
          break;
        }
        case 'DIMENSION':
        case 'INSERT': {
          // 尺寸用 CAD 保存的标注块。缺块时不从坐标推算尺寸或公差。
          const reference = entity as IDimensionEntity | IInsertEntity;
          const block = dxf.blocks?.['block' in reference ? reference.block : reference.name];
          if (!block?.entities?.length || block.xrefPath || block.paperSpace) {
            drawing.incomplete = true;
            break;
          }
          if ('name' in reference) {
            if (!reference.position || reference.columnCount > 1 || reference.rowCount > 1) {
              drawing.incomplete = true;
              break;
            }
            const move = `translate(${xy(reference.position)}) rotate(${checked(reference.rotation ?? 0)})`;
            const scale = `scale(${checked(reference.xScale ?? 1)} ${checked(reference.yScale ?? 1)})`;
            const base = `translate(${checked(-block.position.x)} ${checked(-block.position.y)})`;
            draw(block.entities, `${transform} ${move} ${scale} ${base}`, depth + 1);
          } else if (reference.insertionPoint?.x || reference.insertionPoint?.y) {
            // 不把移位后的标注副本画回原标注位置。
            drawing.incomplete = true;
          } else {
            draw(block.entities, transform, depth + 1);
          }
          break;
        }
        case 'POINT':
          break;
        default:
          drawing.incomplete = true;
      }
    }
    if (group.lines || group.solids || group.labels.length) drawing.groups.push(group);
  }
  draw(dxf.entities ?? []);
  if (!drawing.groups.length)
    throw new PreviewError('模型空间里没有可预览的线框或文字。请用 CAD 查看原图或布局。');
  return drawing;
}
