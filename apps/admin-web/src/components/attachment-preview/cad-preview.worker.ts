import DxfParser from 'dxf-parser';
import { makeDrawing, PreviewError, type DxfDrawing } from './dxf-drawing';

type CadRequest = { file: Blob; format: 'dxf' | 'dwg' };
export type CadResult = { drawing: DxfDrawing } | { error: string };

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

// 只在 DWG 预览时加载本站的 WebAssembly。转换结果留在当前 Worker 的内存中。
async function readDwg(buffer: ArrayBuffer): Promise<Uint8Array> {
  const signature = new TextDecoder().decode(buffer.slice(0, 6));
  if (!/^AC10(15|18|21|24|27|32)$/.test(signature)) {
    throw new PreviewError(
      '未识别到支持的 DWG 文件头。请检查格式，或另存为 2000 至 2018 版 DWG、文本 DXF 或 PDF。',
    );
  }
  if (buffer.byteLength < 256) throw new PreviewError('DWG 文件内容过短，请检查原文件是否完整。');
  let bytes;
  try {
    const { LibreDwg } = await import('@mlightcad/libredwg-web');
    const lib = await LibreDwg.create();
    bytes = lib.dwg_write_dxf(buffer);
  } catch {
    throw new PreviewError('浏览器未能加载或运行 DWG 解析库。请关闭后重试，或用 CAD 查看原图。');
  }
  if (!bytes?.length)
    throw new PreviewError('无法转换这份 DWG。请用 CAD 检查原图，或另存为文本 DXF 或 PDF。');
  if (bytes.byteLength > 16 * 1024 * 1024) {
    throw new PreviewError('DWG 转换后内容过多，请用 CAD 查看原图或导出 PDF。');
  }
  return bytes;
}

function decode(bytes: Uint8Array): string {
  const header = new TextDecoder().decode(bytes.subarray(0, 4096));
  if (/^AC10\d{2}/.test(header)) throw new PreviewError('文件头为 DWG，请核对文件扩展名。');
  if (header.startsWith('AutoCAD Binary DXF') || header.includes('\0')) {
    throw new PreviewError('不能预览二进制 DXF。请另存为文本 DXF 或 PDF。');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    if (/ANSI_936|GBK|GB2312|GB18030/i.test(header)) {
      try {
        return new TextDecoder('gb18030', { fatal: true }).decode(bytes);
      } catch {
        // 旧版中文图纸的编码声明也可能与文件内容不符。
      }
    }
    throw new PreviewError('无法识别文字编码。请另存为 UTF-8 文本 DXF 或 PDF。');
  }
}

function parse(source: string): DxfDrawing {
  // 解析库会跳过未知图元，且会按多段线声明的顶点数循环。先核对原始组码。
  const lines = source.split(/\r\n?|\n/, 800_001);
  if (lines.length > 800_000) throw new PreviewError('图纸内容过多，请用 CAD 查看原图或导出 PDF。');
  if (!/^\s*(0|999)\s*$/.test(lines[0])) {
    throw new PreviewError('文件内容不符合文本 DXF 格式。请用 CAD 检查原图并重新导出。');
  }
  let section = '';
  let entity = '';
  let incomplete = false;
  let viewportId: number | undefined;
  let ended = false;
  let vertexCount = 0;
  let expectedVertices = 0;
  for (let i = 0; i < lines.length - 1; i += 2) {
    if (!/^\d+$/.test(lines[i].trim())) throw new Error();
    const code = Number(lines[i]);
    const value = lines[i + 1].trim();
    if (code === 0) {
      if (expectedVertices !== 0) throw new Error();
      // 默认的布局视口不是图纸线框。其他视口可能定义裁剪和比例，仍要提示。
      if (entity === 'VIEWPORT' && viewportId !== 1) incomplete = true;
      viewportId = undefined;
      if (value === 'EOF') {
        ended = true;
        break;
      }
      if (value === 'ENDSEC') section = '';
      entity = value;
    }
    if (entity === 'SECTION' && code === 2) section = value;
    if (section !== 'BLOCKS' && section !== 'ENTITIES') continue;
    if (entity === 'VIEWPORT') {
      if (code === 69) viewportId = Number(value);
      continue;
    }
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
  if (!ended) throw new PreviewError('没有读到图纸结束标记，请检查文件是否完整。');
  const dxf = new DxfParser().parseSync(source);
  if (!dxf?.entities) throw new PreviewError('未找到图纸中的图元，请用 CAD 检查模型空间。');
  return makeDrawing(dxf, incomplete);
}

self.onmessage = async ({ data }: MessageEvent<CadRequest>) => {
  let result: CadResult;
  try {
    const buffer = await data.file.arrayBuffer();
    const bytes = data.format === 'dwg' ? await readDwg(buffer) : new Uint8Array(buffer);
    result = { drawing: parse(decode(bytes)) };
  } catch (cause) {
    result = {
      error:
        cause instanceof PreviewError
          ? cause.message
          : `无法解析这份 ${data.format.toUpperCase()} 的图元。请用 CAD 检查原图，或重新导出文本 DXF 或 PDF。`,
    };
  }
  self.postMessage(result);
};
