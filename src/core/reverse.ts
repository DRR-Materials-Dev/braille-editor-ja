/**
 * 点字 → 墨字（カタカナ）の逆変換（仕様書 3.3）。
 * 数符・外字符などの文脈を解釈し、1マスごとの読みを返す。
 * 前置符のマスには記号のラベル（数・外・大・゛・゜・拗・つ）を付け、
 * 合成した読み（ガ・キャ 等）は本体のマスに付ける。
 */
import { SIGN, toUnicode, type Cell, type Token } from './cell';
import {
  DAKU_SRC, DIGITS, HANDAKU_SRC, KANA_BASE, LETTERS, NUM_COMMA, NUM_POINT,
  YOON_DAKU_ROWS, YOON_HANDAKU_ROWS, YOON_ROWS,
} from './kana';

export type ReadingKind = 'char' | 'sign' | 'space' | 'unknown';
export interface Reading {
  label: string;
  kind: ReadingKind;
}

const invert = <K, V>(m: Map<K, V>) => new Map<V, K>([...m].map(([k, v]) => [v, k]));

const VALUE_TO_KANA = invert(KANA_BASE);
const VALUE_TO_DIGIT = invert(DIGITS);
const VALUE_TO_LETTER = invert(LETTERS);
const DAKU_OF = invert(DAKU_SRC); // カ → ガ
const HANDAKU_OF = invert(HANDAKU_SRC); // ハ → パ

function yoonTable(rows: Map<string, readonly [string, string, string]>): Map<string, string> {
  const m = new Map<string, string>();
  for (const [i, row] of rows) {
    m.set(row[0], i + 'ャ');
    m.set(row[1], i + 'ュ');
    m.set(row[2], i + 'ョ');
  }
  return m;
}
const COMPOSE = new Map<Cell, Map<string, string>>([
  [SIGN.DAKUTEN, DAKU_OF],
  [SIGN.HANDAKUTEN, HANDAKU_OF],
  [SIGN.YOON, yoonTable(YOON_ROWS)],
  [SIGN.YOON_DAKU, yoonTable(YOON_DAKU_ROWS)],
  [SIGN.YOON_HANDAKU, yoonTable(YOON_HANDAKU_ROWS)],
]);
const SIGN_LABEL = new Map<Cell, string>([
  [SIGN.DAKUTEN, '゛'], [SIGN.HANDAKUTEN, '゜'], [SIGN.YOON, '拗'],
  [SIGN.YOON_DAKU, '拗゛'], [SIGN.YOON_HANDAKU, '拗゜'],
]);

const PERIOD = 50; // 2・5・6の点
const COMMA = SIGN.FOREIGN; // 5・6の点
const QUESTION = 34; // 2・6の点
const EXCLAIM = 22; // 2・3・5の点（ヱと同じ形）
const KAGI = SIGN.TSUNAGI; // 3・6の点（カギ・つなぎ符）

const ch = (label: string): Reading => ({ label, kind: 'char' });
const sg = (label: string): Reading => ({ label, kind: 'sign' });

export function readTokens(tokens: readonly Token[]): (Reading | null)[] {
  const out: (Reading | null)[] = new Array(tokens.length).fill(null);
  let mode: 'kana' | 'num' | 'alpha' = 'kana';
  let capWord = false;
  let capNext = false;
  /** 空白でないマスなら値、そうでなければ -1 */
  const cellAt = (k: number) => (k >= 0 && k < tokens.length && tokens[k] > 0 ? tokens[k] : -1);

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t <= 0) {
      if (t === 0) out[i] = { label: '', kind: 'space' };
      mode = 'kana';
      capWord = capNext = false;
      continue;
    }

    if (mode === 'num') {
      const dg = VALUE_TO_DIGIT.get(t);
      if (dg !== undefined) { out[i] = ch(dg); continue; }
      if ((t === NUM_COMMA || t === NUM_POINT) && VALUE_TO_DIGIT.has(cellAt(i + 1))) {
        out[i] = ch(t === NUM_COMMA ? ',' : '.');
        continue;
      }
      mode = 'kana';
      if (t === SIGN.TSUNAGI) { out[i] = sg('つ'); continue; }
    } else if (mode === 'alpha') {
      if (t === SIGN.CAPITAL) {
        out[i] = sg('大');
        if (cellAt(i + 1) === SIGN.CAPITAL) { out[++i] = sg('大'); capWord = true; } else capNext = true;
        continue;
      }
      const lt = VALUE_TO_LETTER.get(t);
      if (lt !== undefined) {
        out[i] = ch(capWord || capNext ? lt.toUpperCase() : lt);
        capNext = false;
        continue;
      }
      mode = 'kana';
      capWord = capNext = false;
      if (t === SIGN.TSUNAGI) { out[i] = sg('つ'); continue; }
    }

    // ---- かなの文脈 ----
    const next = cellAt(i + 1);
    if (t === SIGN.NUMBER) { out[i] = sg('数'); mode = 'num'; continue; }
    if (t === SIGN.FOREIGN && next > 0) { out[i] = sg('外'); mode = 'alpha'; continue; }

    const table = COMPOSE.get(t);
    const nextKana = VALUE_TO_KANA.get(next);
    if (table && nextKana !== undefined) {
      const composed = table.get(nextKana);
      if (composed) {
        out[i] = sg(SIGN_LABEL.get(t)!);
        out[++i] = ch(composed);
        continue;
      }
    }

    if (t === PERIOD) { out[i] = ch('。'); continue; }
    if (t === COMMA) { out[i] = ch('、'); continue; }
    if (t === QUESTION) { out[i] = ch('？'); continue; }
    if (t === EXCLAIM && next < 0) { out[i] = ch('！'); continue; }
    if (t === KAGI) {
      out[i] = ch(cellAt(i - 1) < 0 ? '「' : '」');
      continue;
    }
    const kana = VALUE_TO_KANA.get(t);
    out[i] = kana !== undefined ? ch(kana) : { label: toUnicode(t), kind: 'unknown' };
  }
  return out;
}
