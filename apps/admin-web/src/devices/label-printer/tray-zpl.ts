import { LodopPrintError } from './print-error.js';

// Zebra printhead densities are specified in whole dots/mm.
export function trayDotsPerMm(printQuality: unknown): number {
  switch (Number(printQuality)) {
    case 203:
      return 8;
    case 300:
      return 12;
    case 600:
      return 24;
    default:
      throw new LodopPrintError(
        'INVALID_SETTINGS',
        '请在烤盘打印机驱动中确认 203、300 或 600 dpi 分辨率',
      );
  }
}

export function buildTrayZpl(codes: readonly string[], dotsPerMm: number): string {
  const commands: string[] = [];
  for (let i = 0; i < codes.length; i += 4) {
    commands.push(`^XA^PON^LH0,0^PW${47 * dotsPerMm}^LL${11 * dotsPerMm}`);
    codes.slice(i, i + 4).forEach((code, column) => {
      // Model 2, level M, explicit byte mode: v1 holds 14 bytes, v2 holds 26.
      // All tray numbers are ASCII and at most 22 bytes, including "p-".
      const modules = code.length <= 14 ? 21 : 25;
      // A 6.8 mm square fits inside the 10 mm circle, including a 4-module quiet zone on each side.
      const moduleDots = Math.floor((6.8 * dotsPerMm) / (modules + 8));
      const halfSymbol = (modules * moduleDots) / 2;
      const left = Math.round((5 + 12 * column) * dotsPerMm - halfSymbol);
      const baseline = Math.round(5.5 * dotsPerMm + halfSymbol);
      const byteCount = String(code.length).padStart(4, '0');
      commands.push(`^FT${left},${baseline},0^BQN,2,${moduleDots},M^FDMM,B${byteCount}${code}^FS`);
    });
    commands.push('^PQ1^XZ');
  }
  return commands.join('\r\n');
}
