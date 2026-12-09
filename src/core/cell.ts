/**
 * 点字1マス = 6ビット整数（0〜63）。仕様書 2.1 のビット割り当て：
 * 1の点=bit0, 2の点=bit1, 3の点=bit2, 4の点=bit3, 5の点=bit4, 6の点=bit5
 */
export type Cell = number;

/** 文書の中身は「トークン」の並び。0〜63 はマス、負の値は制御コード */
export type Token = number;
/** 改行（強制改行） */
export const NL = -1;
/** 改ページ（強制改ページ） */
export const PB = -2;

/** "1246" のような点番号の文字列からマスの値を作る */
export function d(spec: string): Cell {
  let v = 0;
  for (const ch of spec) {
    const n = ch.charCodeAt(0) - 48;
    if (n < 1 || n > 6) throw new Error(`点番号が不正です: ${ch}`);
    v |= 1 << (n - 1);
  }
  return v;
}

export function dotNumbers(c: Cell): number[] {
  const r: number[] = [];
  for (let i = 0; i < 6; i++) if (c & (1 << i)) r.push(i + 1);
  return r;
}

/** 画面描画用の Unicode 点字（U+2800〜） */
export function toUnicode(c: Cell): string {
  return String.fromCodePoint(0x2800 + c);
}

export function describeCell(c: Cell): string {
  return c === 0 ? 'マスあけ' : dotNumbers(c).join('・') + 'の点';
}

export function isValidCell(v: unknown): v is Cell {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 63;
}

/** 前置符など（日本点字表記法） */
export const SIGN = {
  /** 数符 3・4・5・6の点 (0x3C) */
  NUMBER: d('3456'),
  /** 外字符 5・6の点 (0x30) ※読点と同じ形 */
  FOREIGN: d('56'),
  /** 大文字符 6の点 (0x20) ※半濁音符と同じ形 */
  CAPITAL: d('6'),
  /** 濁音符 5の点 */
  DAKUTEN: d('5'),
  /** 半濁音符 6の点 */
  HANDAKUTEN: d('6'),
  /** 拗音符 4の点 */
  YOON: d('4'),
  /** 拗濁音符 4・5の点 */
  YOON_DAKU: d('45'),
  /** 拗半濁音符 4・6の点 */
  YOON_HANDAKU: d('46'),
  /** 第1つなぎ符 3・6の点 */
  TSUNAGI: d('36'),
} as const;
