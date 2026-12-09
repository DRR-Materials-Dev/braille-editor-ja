/**
 * かな・テキスト直接入力 → 点字トークン（仕様書 3.1-2）
 *
 * 対応範囲（日本点字表記法の基本部分）:
 *  - 清音・濁音・半濁音・拗音・拗濁音・拗半濁音・促音・長音・撥音
 *  - 数字（数符の自動挿入、位取り点・小数点）
 *  - アルファベット（外字符、大文字符、二重大文字符）
 *  - 数字・アルファベットの直後の仮名には第1つなぎ符を挟む
 *  - 句読点など一部の記号
 * 特殊音（ファ・ティ・ウィ 等の小さいァィゥェォを含む音）は未対応。
 * 変換できなかった文字は unsupported に返す。
 */
import { d, NL, SIGN, type Cell, type Token } from './cell';

const BASE_DOTS: Record<string, string> = {
  ア: '1', イ: '12', ウ: '14', エ: '124', オ: '24',
  カ: '16', キ: '126', ク: '146', ケ: '1246', コ: '246',
  サ: '156', シ: '1256', ス: '1456', セ: '12456', ソ: '2456',
  タ: '135', チ: '1235', ツ: '1345', テ: '12345', ト: '2345',
  ナ: '13', ニ: '123', ヌ: '134', ネ: '1234', ノ: '234',
  ハ: '136', ヒ: '1236', フ: '1346', ヘ: '12346', ホ: '2346',
  マ: '1356', ミ: '12356', ム: '13456', メ: '123456', モ: '23456',
  ヤ: '34', ユ: '346', ヨ: '345',
  ラ: '15', リ: '125', ル: '145', レ: '1245', ロ: '245',
  ワ: '3', ヰ: '23', ヱ: '235', ヲ: '35',
  ン: '356', ッ: '2', ー: '25',
};

const toCells = (o: Record<string, string>) =>
  new Map<string, Cell>(Object.entries(o).map(([k, v]) => [k, d(v)]));

export const KANA_BASE = toCells(BASE_DOTS);

/** 濁音 → 元の清音 */
export const DAKU_SRC = new Map<string, string>(Object.entries({
  ガ: 'カ', ギ: 'キ', グ: 'ク', ゲ: 'ケ', ゴ: 'コ',
  ザ: 'サ', ジ: 'シ', ズ: 'ス', ゼ: 'セ', ゾ: 'ソ',
  ダ: 'タ', ヂ: 'チ', ヅ: 'ツ', デ: 'テ', ド: 'ト',
  バ: 'ハ', ビ: 'ヒ', ブ: 'フ', ベ: 'ヘ', ボ: 'ホ',
  ヴ: 'ウ',
}));
/** 半濁音 → 元の清音 */
export const HANDAKU_SRC = new Map<string, string>(Object.entries({
  パ: 'ハ', ピ: 'ヒ', プ: 'フ', ペ: 'ヘ', ポ: 'ホ',
}));

type Row = readonly [string, string, string]; // ャ・ュ・ョ のときに使う ア段・ウ段・オ段
/** 拗音: 拗音符 + 同じ行の ア段/ウ段/オ段 */
export const YOON_ROWS = new Map<string, Row>([
  ['キ', ['カ', 'ク', 'コ']], ['シ', ['サ', 'ス', 'ソ']], ['チ', ['タ', 'ツ', 'ト']],
  ['ニ', ['ナ', 'ヌ', 'ノ']], ['ヒ', ['ハ', 'フ', 'ホ']], ['ミ', ['マ', 'ム', 'モ']],
  ['リ', ['ラ', 'ル', 'ロ']],
]);
export const YOON_DAKU_ROWS = new Map<string, Row>([
  ['ギ', ['カ', 'ク', 'コ']], ['ジ', ['サ', 'ス', 'ソ']], ['ヂ', ['タ', 'ツ', 'ト']],
  ['ビ', ['ハ', 'フ', 'ホ']],
]);
export const YOON_HANDAKU_ROWS = new Map<string, Row>([['ピ', ['ハ', 'フ', 'ホ']]]);
const SMALL_Y = new Map<string, number>([['ャ', 0], ['ュ', 1], ['ョ', 2]]);

export const DIGITS = toCells({
  '1': '1', '2': '12', '3': '14', '4': '145', '5': '15',
  '6': '124', '7': '1245', '8': '125', '9': '24', '0': '245',
});
const DIGIT_CELLS = new Set(DIGITS.values());
/** 数の中の位取り点・小数点 */
export const NUM_COMMA = d('3');
export const NUM_POINT = d('2');

export const LETTERS = toCells({
  a: '1', b: '12', c: '14', d: '145', e: '15', f: '124', g: '1245', h: '125', i: '24', j: '245',
  k: '13', l: '123', m: '134', n: '1345', o: '135', p: '1234', q: '12345', r: '1235', s: '234', t: '2345',
  u: '136', v: '1236', w: '2456', x: '1346', y: '13456', z: '1356',
});

/** 記号（NFKC 正規化後の文字で引く） */
export const PUNCT = toCells({
  '。': '256', '、': '56', '?': '26', '!': '235', '「': '36', '」': '36',
});

const SPACE_AFTER = new Map<string, number>([['。', 2], ['、', 1], ['?', 1], ['!', 1]]);

export interface ConvertResult {
  tokens: Token[];
  /** 変換できなかった文字（重複なし） */
  unsupported: string[];
}

function toKatakana(ch: string): string {
  const c = ch.codePointAt(0)!;
  return c >= 0x3041 && c <= 0x3096 ? String.fromCodePoint(c + 0x60) : ch;
}

function kanaCells(ch: string, next: string | undefined): { cells: Cell[]; used: number } | null {
  const yi = next === undefined ? undefined : SMALL_Y.get(next);
  if (yi !== undefined) {
    const pairs: [Map<string, Row>, Cell][] = [
      [YOON_ROWS, SIGN.YOON], [YOON_DAKU_ROWS, SIGN.YOON_DAKU], [YOON_HANDAKU_ROWS, SIGN.YOON_HANDAKU],
    ];
    for (const [rows, sign] of pairs) {
      const row = rows.get(ch);
      if (row) return { cells: [sign, KANA_BASE.get(row[yi])!], used: 2 };
    }
  }
  const b = KANA_BASE.get(ch);
  if (b !== undefined) return { cells: [b], used: 1 };
  const ds = DAKU_SRC.get(ch);
  if (ds) return { cells: [SIGN.DAKUTEN, KANA_BASE.get(ds)!], used: 1 };
  const hs = HANDAKU_SRC.get(ch);
  if (hs) return { cells: [SIGN.HANDAKUTEN, KANA_BASE.get(hs)!], used: 1 };
  return null;
}

const isLetter = (ch: string | undefined) => ch !== undefined && /^[A-Za-z]$/.test(ch);

export function textToBraille(text: string): ConvertResult {
  const chars = Array.from(text.normalize('NFKC').replace(/\r\n?/g, '\n')).map(toKatakana);
  const out: Token[] = [];
  const unsupported = new Set<string>();
  let prev: 'none' | 'num' | 'alpha' | 'kana' = 'none';

  for (let i = 0; i < chars.length; ) {
    const ch = chars[i];

    if (ch === '\n') { out.push(NL); prev = 'none'; i++; continue; }
    if (ch === ' ' || ch === '\t') { out.push(0); prev = 'none'; i++; continue; }

    const dg = DIGITS.get(ch);
    if (dg !== undefined) {
      if (prev !== 'num') out.push(SIGN.NUMBER);
      out.push(dg);
      prev = 'num';
      i++;
      continue;
    }
    if (prev === 'num' && (ch === ',' || ch === '.') && DIGITS.has(chars[i + 1])) {
      out.push(ch === ',' ? NUM_COMMA : NUM_POINT);
      i++;
      continue;
    }

    if (isLetter(ch)) {
      let j = i;
      while (isLetter(chars[j])) j++;
      const word = chars.slice(i, j).join('');
      out.push(SIGN.FOREIGN);
      const allCaps = word.length >= 2 && word === word.toUpperCase();
      if (allCaps) out.push(SIGN.CAPITAL, SIGN.CAPITAL); // 二重大文字符
      for (const c of word) {
        if (!allCaps && c !== c.toLowerCase()) out.push(SIGN.CAPITAL);
        out.push(LETTERS.get(c.toLowerCase())!);
      }
      prev = 'alpha';
      i = j;
      continue;
    }

    const k = kanaCells(ch, chars[i + 1]);
    if (k) {
      // 数字の直後のア行・ラ行（数字と同じ形）と、アルファベットの直後の仮名には第1つなぎ符
      if ((prev === 'num' && DIGIT_CELLS.has(k.cells[0])) || prev === 'alpha') out.push(SIGN.TSUNAGI);
      out.push(...k.cells);
      prev = 'kana';
      i += k.used;
      continue;
    }

    const p = PUNCT.get(ch);
    if (p !== undefined) {
      out.push(p);
      prev = 'none';
      i++;
      // 句読点などの後のマスあけ（読点・？・！は1マス、句点は2マス）。
      // 行末・文末・カギ閉じの前ではあけない。入力にある空白の方が多ければそれに従う。
      const need = SPACE_AFTER.get(ch) ?? 0;
      if (need > 0) {
        let typed = 0;
        while (chars[i] === ' ' || chars[i] === '\t') { typed++; i++; }
        const nx = chars[i];
        const n = nx === undefined || nx === '\n' || nx === '」' ? typed : Math.max(need, typed);
        for (let s = 0; s < n; s++) out.push(0);
      }
      continue;
    }

    unsupported.add(ch);
    i++;
  }
  return { tokens: out, unsupported: [...unsupported] };
}
