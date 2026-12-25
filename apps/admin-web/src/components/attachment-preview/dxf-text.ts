const symbols: Record<string, string> = { d: '°', c: '∅', p: '±', o: '', u: '' };
const escapes: Record<string, string> = {
  P: '\n',
  '~': '\u00a0',
  '\\': '\\',
  '{': '{',
  '}': '}',
  L: '',
  l: '',
  O: '',
  o: '',
};

function isTextStyle(command: string): boolean {
  return (
    /^(?:A[012]|[Cc]\d+|px?q[lcrjd])$/.test(command) ||
    /^[HWTQ][+-]?(?:\d+(?:\.\d*)?|\.\d+)x?$/.test(command) ||
    /^[Ff][^\\{}|;]+(?:\|[bicp]\d+)*$/.test(command)
  );
}

/** 只取纯文字。无法识别的标注整条省略，避免把残缺的尺寸或已划掉的内容当作有效值。 */
export function readDxfText(raw: string, multiline = true): string[] | null {
  let text = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (raw.startsWith('%%', i)) {
      const code = raw[i + 2]?.toLowerCase();
      const value = code === '%' && !multiline ? '%' : symbols[code];
      if (value === undefined) return null;
      text += value;
      i += 2;
    } else if (raw.startsWith('\\U+', i)) {
      const hex = raw.slice(i + 3, i + 7);
      if (!/^[0-9a-f]{4}$/i.test(hex)) return null;
      text += String.fromCharCode(parseInt(hex, 16));
      i += 6;
    } else if (!multiline) {
      text += char;
    } else if (char === '{') {
      if (++depth > 8) return null;
    } else if (char === '}') {
      if (--depth < 0) return null;
    } else if (char === '\\') {
      const code = raw[++i];
      if (escapes[code] !== undefined) {
        text += escapes[code];
        continue;
      }
      const end = raw.indexOf(';', i);
      if (end === -1) return null;
      const command = raw.slice(i, end);
      if (code === 'S') {
        // 只展平两项数字，保留原有顺序、符号和小数位。
        const parts = command
          .slice(1)
          .split(/[#^/]/)
          .map((part) => part.trim());
        const number = /^[+−-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
        if (parts.length !== 2 || parts.some((part) => !number.test(part))) return null;
        if (text && !/\s/.test(text[text.length - 1])) text += ' ';
        text += parts.join(' / ');
      } else if (!isTextStyle(command)) return null;
      i = end;
    } else if (char === '^') {
      if (raw[++i] !== 'J') return null;
      text += '\n';
    } else {
      text += char;
    }
  }
  if (depth || !text.trim() || /<>|\[\]|%<|>%|\\M\+|\$[A-Z0-9+-]/.test(text)) return null;
  // 拒绝控制字符、方向覆盖符、孤立代理项及依赖原字体的私用字形。
  if (/[\x00-\x09\x0b-\x1f\u202a-\u202e\u2066-\u2069\ud800-\uf8ff\ufffd]/u.test(text)) return null;
  return text.split('\n');
}
