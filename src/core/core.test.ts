import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { d, NL, PB, SIGN, toUnicode } from './cell';
import { cellToNabcc, nabccToCell, NABCC_TABLE } from './nabcc';
import { exportBseText, importBseText } from './bse';
import { textToBraille } from './kana';
import { readTokens } from './reverse';
import { indexAt, layout } from './layout';
import { fromDocJson, toDocJson } from './docjson';

describe('cell', () => {
  it('仕様書 2.1 のビット割り当て', () => {
    expect(d('1')).toBe(0x01);
    expect(d('6')).toBe(0x20);
    expect(d('3456')).toBe(0x3c);
    expect(SIGN.NUMBER).toBe(0x3c);
    expect(SIGN.FOREIGN).toBe(0x30);
    expect(SIGN.CAPITAL).toBe(0x20);
    expect(toUnicode(63)).toBe('⠿');
  });
});

describe('NABCC', () => {
  it('仕様書 4.3 の対応', () => {
    expect(NABCC_TABLE.length).toBe(64);
    expect(cellToNabcc(0)).toBe(' ');
    expect(cellToNabcc(1)).toBe('A');
    expect(cellToNabcc(3)).toBe('B');
    expect(cellToNabcc(63)).toBe('=');
    expect(cellToNabcc(16)).toBe('"');
    expect(cellToNabcc(51)).toBe('\\');
  });
  it('全64マスが往復する', () => {
    for (let v = 0; v < 64; v++) expect(nabccToCell(cellToNabcc(v))).toBe(v);
  });
  it('小文字は大文字と同じマス', () => {
    expect(nabccToCell('a')).toBe(1);
    expect(nabccToCell('{')).toBe(nabccToCell('['));
  });
});

describe('BSE', () => {
  const setup = { cellsPerLine: 32, linesPerPage: 18 };
  it('ヘッダー・CRLF・FF を出力する', () => {
    const s = exportBseText([1, 2, NL, 3, PB, 60, 1], setup);
    expect(s).toBe('BSE01 32 18\r\nA1\r\nB\r\n\f\r\n#A\r\n\f\r\n');
  });
  it('ヘッダーなしも出せる', () => {
    expect(exportBseText([1], setup, { header: false })).toBe('A\r\n\f\r\n');
  });
  it('書き出し → 読み込みで内容が戻る', () => {
    const tokens = [1, 3, 0, 9, NL, NL, 60, 1, PB, 63, NL, 2];
    const r = importBseText(exportBseText(tokens, setup));
    expect(r.setup).toEqual(setup);
    expect(r.tokens).toEqual(tokens);
    expect(r.warnings).toEqual([]);
  });
  it('ヘッダーなし・LF のみ・末尾 FF なしでも読める', () => {
    const r = importBseText('A1\nB\f#A');
    expect(r.setup).toBeUndefined();
    expect(r.tokens).toEqual([1, 2, NL, 3, PB, 60, 1]);
  });
  it('NABCC 以外の文字は警告して読み飛ばす', () => {
    const r = importBseText('A~あB');
    expect(r.tokens).toEqual([1, 24, 3]); // ~ は ^ と同じ
    expect(r.warnings.length).toBe(1);
  });
});

describe('かな → 点字', () => {
  const conv = (s: string) => textToBraille(s).tokens;
  it('清音', () => {
    expect(conv('あか')).toEqual([d('1'), d('16')]);
  });
  it('濁音・半濁音は2マス', () => {
    expect(conv('ガパ')).toEqual([SIGN.DAKUTEN, d('16'), SIGN.HANDAKUTEN, d('136')]);
  });
  it('拗音・拗濁音・拗半濁音', () => {
    expect(conv('きゃ')).toEqual([SIGN.YOON, d('16')]);
    expect(conv('じゅ')).toEqual([SIGN.YOON_DAKU, d('1456')]);
    expect(conv('ぴょ')).toEqual([SIGN.YOON_HANDAKU, d('2346')]);
  });
  it('数字は数符を前に付ける', () => {
    expect(conv('123')).toEqual([SIGN.NUMBER, d('1'), d('12'), d('14')]);
    expect(conv('1,000')).toEqual([SIGN.NUMBER, d('1'), d('3'), d('245'), d('245'), d('245')]);
    expect(conv('1 2')).toEqual([SIGN.NUMBER, d('1'), 0, SIGN.NUMBER, d('12')]);
  });
  it('数字の直後のア行・ラ行にはつなぎ符', () => {
    expect(conv('5エン')).toEqual([SIGN.NUMBER, d('15'), SIGN.TSUNAGI, d('124'), d('356')]);
    expect(conv('3カイ')).toEqual([SIGN.NUMBER, d('14'), d('16'), d('12')]);
  });
  it('アルファベットは外字符、大文字は大文字符', () => {
    expect(conv('ab')).toEqual([SIGN.FOREIGN, d('1'), d('12')]);
    expect(conv('Ab')).toEqual([SIGN.FOREIGN, SIGN.CAPITAL, d('1'), d('12')]);
    expect(conv('PC')).toEqual([SIGN.FOREIGN, SIGN.CAPITAL, SIGN.CAPITAL, d('1234'), d('14')]);
  });
  it('全角英数字もそのまま扱う', () => {
    expect(conv('１')).toEqual([SIGN.NUMBER, d('1')]);
  });
  it('変換できない文字を返す', () => {
    const r = textToBraille('漢ファ');
    expect(r.unsupported).toEqual(['漢', 'ァ']);
  });
  it('改行・空白', () => {
    expect(conv('ア イ\nウ')).toEqual([d('1'), 0, d('12'), NL, d('14')]);
  });
});

describe('点字 → カタカナ', () => {
  const read = (s: string) =>
    readTokens(textToBraille(s).tokens).map((r) => (!r ? '⏎' : r.kind === 'space' ? ' ' : r.label)).filter((l) => !['数', '外', '大', '゛', '゜', '拗', '拗゛', '拗゜', 'つ'].includes(l)).join('');
  it('かな変換と往復する', () => {
    for (const s of ['ガッコー', 'キャ ジュ ピョ', '123', '5エン', 'Abc', 'PC', '3.14', 'ア、 イ。']) {
      expect(read(s)).toBe(s);
    }
  });
  it('句読点の後のマスあけを補う', () => {
    expect(textToBraille('ア、イ。ウ').tokens).toEqual([d('1'), d('56'), 0, d('12'), d('256'), 0, 0, d('14')]);
    expect(textToBraille('「ア。」').tokens).toEqual([d('36'), d('1'), d('256'), d('36')]);
  });
  it('外字符と読点を区別する', () => {
    const r = readTokens([d('1'), SIGN.FOREIGN, 0, SIGN.FOREIGN, d('1')]);
    expect(r[1]!.label).toBe('、');
    expect(r[3]!.label).toBe('外');
    expect(r[4]!.label).toBe('a');
  });
});

describe('レイアウト', () => {
  const setup = { cellsPerLine: 5, linesPerPage: 2 };
  it('単語を次の行へ送る', () => {
    // [AAA] [AAA] → 1行目 "AAA "、2行目 "AAA"
    const lay = layout([1, 1, 1, 0, 1, 1, 1], setup);
    expect(lay.pages[0].length).toBe(2);
    expect(lay.pages[0][0].cells).toEqual([0, 1, 2, 3]);
    expect(lay.pages[0][1].cells).toEqual([4, 5, 6]);
  });
  it('行末にあふれた空白は次の行に出さない', () => {
    const lay = layout([1, 1, 1, 1, 1, 0, 1], setup);
    expect(lay.pages[0][1].cells).toEqual([6]);
    expect(lay.pos[5]).toEqual({ page: 0, line: 0, col: 5 });
  });
  it('行数が上限に達したら次のページ', () => {
    const lay = layout([1, NL, 1, NL, 1], setup);
    expect(lay.pages.length).toBe(2);
    expect(lay.pos[4]).toEqual({ page: 1, line: 0, col: 0 });
  });
  it('ページがちょうど埋まった後の改ページで空のページを作らない', () => {
    const lay = layout([1, NL, 1, PB, 1], setup);
    expect(lay.pages.length).toBe(2);
    expect(lay.pages[1][0].cells).toEqual([4]);
  });
  it('1行より長い単語は分割するが前置符の直後では切らない', () => {
    // 4マス + 数符 + 数字 → 数符は次の行へ
    const lay = layout([1, 1, 1, 1, SIGN.NUMBER, 1, 1], setup);
    expect(lay.pages[0][0].cells).toEqual([0, 1, 2, 3]);
    expect(lay.pages[0][1].cells).toEqual([4, 5, 6]);
  });
  it('末尾の改行の後は空の行にカーソルがある', () => {
    const lay = layout([1, NL], setup);
    expect(lay.pos[2]).toEqual({ page: 0, line: 1, col: 0 });
  });
  it('indexAt で行末をクリックすると改行の前', () => {
    const lay = layout([1, 1, NL, 1], setup);
    expect(indexAt(lay, 0, 0, 4)).toBe(2);
    expect(indexAt(lay, 0, 0, 1)).toBe(1);
  });
});

describe('サンプル', () => {
  it('サンプル sample-kana.txt はすべて変換でき、読み戻すと元の文になる', () => {
    const src = readFileSync(new URL('../../public/samples/sample-kana.txt', import.meta.url), 'utf-8');
    const r = textToBraille(src);
    expect(r.unsupported).toEqual([]);
    const text = readTokens(r.tokens)
      .map((x) => (!x ? '\n' : x.kind === 'space' ? ' ' : x.kind === 'sign' ? '' : x.label))
      .join('');
    const expected = Array.from(src.replace(/\r\n?/g, '\n'))
      .map((c) => { const p = c.codePointAt(0)!; return p >= 0x3041 && p <= 0x3096 ? String.fromCodePoint(p + 0x60) : c; })
      .join('')
      .replace(/。 /g, '。  '); // 句点の後は2マスあけになる
    expect(text).toBe(expected);
  });
});

describe('JSON', () => {
  it('仕様書 2.2 の形で保存し、往復する', () => {
    const setup = { cellsPerLine: 32, linesPerPage: 18 };
    const tokens = [1, 3, NL, 9, PB, 60];
    const j = toDocJson(tokens, setup, 'テスト');
    expect(j.pages[0].lines).toEqual([[1, 3], [9]]);
    expect(j.pages[1].pageNumber).toBe(2);
    expect(fromDocJson(JSON.parse(JSON.stringify(j))).tokens).toEqual(tokens);
    const noStream = { ...j, stream: undefined };
    expect(fromDocJson(noStream).tokens).toEqual(tokens);
  });
});
