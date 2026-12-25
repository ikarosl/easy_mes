import DxfParser from 'dxf-parser';
import { makeDrawing, PreviewError, type DxfDrawing } from './dxf-drawing';

export type DxfResult = { drawing: DxfDrawing } | { error: string };

const supported = new Set([
  'BLOCK',
  'ENDBLK',
  'VERTEX',
  'SEQEND',
  'POLYLINE',
  'LWPOLYLINE',
  'LINE',
  'CIRCLE',
  'ARC',
  'SOLID',
  'TEXT',
  'MTEXT',
  'INSERT',
  'DIMENSION',
  'POINT',
]);

function decode(bytes: ArrayBuffer): string {
  const header = new TextDecoder().decode(bytes.slice(0, 4096));
  if (header.startsWith('AutoCAD Binary DXF') || header.includes('\0')) {
    throw new PreviewError('不能预览二进制图纸。请另存为文本 DXF 或 PDF。');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    if (/ANSI_936|GBK/i.test(header)) {
      return new TextDecoder('gb18030', { fatal: true }).decode(bytes);
    }
    throw new PreviewError('无法识别文字编码。请另存为 UTF-8 文本 DXF 或 PDF。');
  }
}

function parse(source: string): DxfDrawing {
  // 解析库会跳过未知图元，且会按多段线声明的顶点数循环。先核对原始组码。
  const lines = source.split(/\r\n?|\n/, 800_001);
  if (lines.length > 800_000) throw new PreviewError('图纸内容过多，请用 CAD 查看原图或导出 PDF。');
  let section = '';
  let entity = '';
  let incomplete = false;
  let ended = false;
  let vertexCount = 0;
  let expectedVertices = 0;
  for (let i = 0; i < lines.length - 1; i += 2) {
    if (!/^\d+$/.test(lines[i].trim())) throw new Error();
    const code = Number(lines[i]);
    const value = lines[i + 1].trim();
    if (code === 0) {
      if (expectedVertices !== 0) throw new Error();
      if (value === 'EOF') {
        ended = true;
        break;
      }
      if (value === 'ENDSEC') section = '';
      entity = value;
    }
    if (entity === 'SECTION' && code === 2) section = value;
    if (section !== 'BLOCKS' && section !== 'ENTITIES') continue;
    if (code === 0 && !supported.has(entity)) incomplete = true;
    if (entity === 'LWPOLYLINE' && code === 10) expectedVertices--;
    if (entity === 'LWPOLYLINE' && code === 90) {
      if (expectedVertices !== 0) throw new Error();
      expectedVertices = Number(value);
      vertexCount += expectedVertices;
      if (!/^\d+$/.test(value) || vertexCount > 80_000) {
        throw new PreviewError('多段线的顶点数量异常或过多，请用 CAD 检查原图。');
      }
    }
    // 部分图元的解析结果不含法向量，直接取平面坐标会把镜像孔位画反。
    if (
      ((code === 210 || code === 220) && Number(value) !== 0) ||
      (code === 230 && Number(value) !== 1)
    ) {
      throw new PreviewError('图纸含有暂不支持的镜像或倾斜坐标，请用 CAD 查看原图或导出 PDF。');
    }
  }
  if (!ended) throw new Error();
  const dxf = new DxfParser().parseSync(source);
  if (!dxf?.entities) throw new Error();
  return makeDrawing(dxf, incomplete);
}

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  let result: DxfResult;
  try {
    result = { drawing: parse(decode(await data.arrayBuffer())) };
  } catch (cause) {
    result = {
      error:
        cause instanceof PreviewError
          ? cause.message
          : '无法解析这份 DXF。请用 CAD 检查原图，或重新导出文本 DXF 或 PDF。',
    };
  }
  self.postMessage(result);
};
