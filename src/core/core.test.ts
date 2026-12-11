import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { d, NL, PB, SIGN, toUnicode } from './cell';
import { cellToNabcc, nabccToCell, NABCC_TABLE } from './nabcc';
import { exportBseText, importBseText } from './bse';
import { besSetupProblem, exportBes } from './bes';
import { textToBraille } from './kana';
import { readTokens } from './reverse';
import { indexAt, layout } from './layout';
import { fromDocJson, toDocJson } from './docjson';
import { checkMeasure, defaultMeasureInput, dotPosition, findSlate, PAPERS, sheetProblem, SLATES, toMeasure, type MeasureInput, type SheetOptions } from './slate';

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

describe('BES', () => {
  const setup = { cellsPerLine: 32, linesPerPage: 18 };
  const date = new Date(2026, 11, 9);
  const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  const FE13 = new Array(13).fill(0xfe);

  // T・エディタ3（ver.9.88.2a）で作った実ファイル（32マス×18行、1ページ）の 0x400 以降。
  // 1行目は空（改行なし）、2行目「アイウエオ」、3行目「□□数符12345」、4・5行目は空の改行。
  const SAMPLE_PAGES = [
    0xff, 0x26, 0x00, 0xfd,
    0xfe,
    0xa1, 0xa3, 0xa9, 0xab, 0xaa, 0x0d, 0xfe,
    0xa0, 0xa0, 0xdc, 0xa1, 0xa3, 0xa9, 0xb9, 0xb1, 0x0d, 0xfe,
    0x0d, 0xfe, 0x0d, 0xfe,
    ...FE13,
    0xff,
  ];

  it('ヘッダーが T・エディタ3 の実ファイルと同じ', () => {
    const b = exportBes([1], setup, { date });
    expect(ascii(b, 0, 0x20)).toBe('%BET400%2026/12/09  E03318     0');
    expect([...b.slice(0x20, 512)].every((x) => x === 0x20)).toBe(true);
    expect([...b.slice(512, 516)]).toEqual([0xff, 0xff, 0xff, 0x54]);
    expect([...b.slice(516, 1024)].every((x) => x === 0x20)).toBe(true);
    expect(b[1024]).toBe(0xff);
  });

  it('本文が T・エディタ3 の実ファイルと同じ（1行目の改行の有無だけ違う）', () => {
    const tokens = [NL, 1, 3, 9, 11, 10, NL, 0, 0, 60, 1, 3, 9, 25, 17, NL, NL, NL];
    const b = exportBes(tokens, setup, { date });
    // このソフトでは空の行を改行でしか作れないので、1行目に 0x0D が 1バイト増える
    const expected = [...SAMPLE_PAGES];
    expected.splice(4, 0, 0x0d);
    expected[1] = 0x27;
    expect([...b.slice(1024)]).toEqual(expected);
  });

  it('改行は 0D FE、折り返しは FE、余った行は FE で埋める', () => {
    const narrow = { cellsPerLine: 3, linesPerPage: 4 };
    // 「AB C」が 3マスで折り返して「AB」「C」、強制改行のあと「D」
    const b = exportBes([1, 3, 0, 9, NL, 25], narrow, { date });
    expect([...b.slice(1025)]).toEqual([
      14, 0, 0xfd, 0xa1, 0xa3, 0xa0, 0xfe, 0xa9, 0x0d, 0xfe, 0xb9, 0x0d, 0xfe, 0xfe, 0xff,
    ]);
  });

  it('行末の空白は、改行の行では省き、折り返しの行では残す', () => {
    const narrow = { cellsPerLine: 3, linesPerPage: 2 };
    // 「AB C 」: 「AB 」で折り返して「C 」。「C」の後ろの空白は改行の前なので省く
    const b = exportBes([1, 3, 0, 9, 0, NL], narrow, { date });
    expect([...b.slice(1025)]).toEqual([
      10, 0, 0xfd, 0xa1, 0xa3, 0xa0, 0xfe, 0xa9, 0x0d, 0xfe, 0xff,
    ]);
  });

  it('改行でページがちょうど埋まっても、空のページを足さない', () => {
    const two = { cellsPerLine: 32, linesPerPage: 2 };
    const b = exportBes([1, NL, 2, NL], two, { date });
    expect(ascii(b, 0x1a, 0x20)).toBe('     0');
    expect([...b.slice(1025)]).toEqual([9, 0, 0xfd, 0xa1, 0x0d, 0xfe, 0xa2, 0x0d, 0xfe, 0xff]);
  });

  it('ページごとに長さを付け、ページ数を数える', () => {
    const two = { cellsPerLine: 32, linesPerPage: 2 };
    const b = exportBes([1, PB, 2, NL], two, { date });
    expect(ascii(b, 0x1a, 0x20)).toBe('     1');
    expect([...b.slice(1025)]).toEqual([
      7, 0, 0xfd, 0xa1, 0x0d, 0xfe, 0xfe,
      7, 0, 0xfd, 0xa2, 0x0d, 0xfe, 0xfe,
      0xff,
    ]);
  });

  it('全マス（0〜63）が 0xA0〜0xDF になる', () => {
    const all = Array.from({ length: 63 }, (_, i) => i + 1);
    const b = exportBes(all, { cellsPerLine: 98, linesPerPage: 18 }, { date });
    expect([...b.slice(1028, 1028 + 63)]).toEqual(all.map((c) => 0xa0 + c));
  });

  it('2桁に収まらない設定は断る', () => {
    expect(besSetupProblem({ cellsPerLine: 99, linesPerPage: 18 })).not.toBeNull();
    expect(besSetupProblem({ cellsPerLine: 98, linesPerPage: 99 })).toBeNull();
    expect(() => exportBes([1], { cellsPerLine: 32, linesPerPage: 100 })).toThrow();
  });
});

describe('slate（点字器）', () => {
  const input: MeasureInput = { dot13: 4.6, dot14: 2.2, cellSpan: 54, cellCount: 10, lineSpan: 52, lineCount: 5 };
  const base: SheetOptions = { paper: 'B5', mirror: false, left: 10, top: 15 };

  it('一覧の id は重ならず、選んだときの行数は窓の行数以上', () => {
    expect(new Set(SLATES.map((s) => s.id)).size).toBe(SLATES.length);
    for (const s of SLATES) expect(s.pageLines).toBeGreaterThanOrEqual(s.windowLines);
    expect(findSlate('n632')).toMatchObject({ cells: 32, windowLines: 6, pageLines: 18 });
  });

  it('実測済みの点字器は、その寸法をはじめの値にする', () => {
    const n632 = findSlate('n632')!;
    const mi = defaultMeasureInput(n632, 32, 18);
    expect(mi).toEqual({ dot13: 4.2, dot14: 2.1, cellSpan: 158.2, cellCount: 31, lineSpan: 51.5, lineCount: 5 });
    expect(mi).not.toBe(n632.measured); // 書き換えても一覧に響かない
    expect(checkMeasure(mi).errors).toEqual([]);
    // 点の縦 2.1mm は JIS の範囲外だが、実測済みの値そのままなら注意を出さない
    expect(checkMeasure(mi).warnings.length).toBe(1);
    expect(checkMeasure(mi, n632).warnings).toEqual([]);
    expect(checkMeasure({ ...mi, dot13: 4.0 }, n632).warnings.length).toBe(1);
    expect(Number.isNaN(defaultMeasureInput(findSlate('p6'), 30, 18).dot13)).toBe(true);
  });

  it('測った長さから間隔を出す', () => {
    expect(toMeasure(input)).toEqual({ dotV: 2.3, dotH: 2.2, cellPitch: 5.4, linePitch: 10.4 });
    const c = checkMeasure(input);
    expect(c.errors).toEqual([]);
    expect(c.warnings).toEqual([]);
  });

  it('空欄や矛盾は誤りに、JIS の範囲外は注意にする', () => {
    expect(checkMeasure({ ...input, dot13: NaN }).errors.length).toBe(1);
    expect(checkMeasure({ ...input, cellCount: 0 }).errors.length).toBe(1);
    expect(checkMeasure({ ...input, cellSpan: 20 }).errors.length).toBe(1); // マス 2.0 < 点の横 2.2
    const w = checkMeasure({ ...input, dot13: 4.2 }); // 縦 2.1
    expect(w.errors).toEqual([]);
    expect(w.warnings.length).toBe(1);
  });

  it('点の位置と左右反転', () => {
    const m = toMeasure(input);
    expect(dotPosition(0, 0, 1, m, base)).toEqual({ x: 10, y: 15 });
    const p = dotPosition(1, 2, 6, m, base);
    expect(p.x).toBeCloseTo(10 + 10.8 + 2.2);
    expect(p.y).toBeCloseTo(15 + 10.4 + 4.6);
    const r = dotPosition(1, 2, 6, m, { ...base, mirror: true });
    expect(r.x).toBeCloseTo(PAPERS.B5.w - p.x);
    expect(r.y).toBeCloseTo(p.y);
    // 反転すると、①は④より右に来る
    expect(dotPosition(0, 0, 1, m, { ...base, mirror: true }).x).toBeGreaterThan(dotPosition(0, 0, 4, m, { ...base, mirror: true }).x);
  });

  it('用紙に入らないときは理由を返す', () => {
    const m = toMeasure(input);
    expect(sheetProblem(32, 18, m, base)).toBeNull();
    expect(sheetProblem(32, 18, m, { ...base, paper: 'hagaki' })).toMatch(/幅/);
    expect(sheetProblem(32, 30, m, base)).toMatch(/高さ/);
  });

  it('JSON 保存で点字器が残り、マス数の合わない点字器は捨てる', () => {
    const j = toDocJson([d('1')], { cellsPerLine: 32, linesPerPage: 18, slateId: 'n632' }, 't');
    expect(j.metadata.slate).toBe('n632');
    expect(fromDocJson(j).setup).toEqual({ cellsPerLine: 32, linesPerPage: 18, slateId: 'n632' });
    expect(fromDocJson({ ...j, metadata: { ...j.metadata, cellsPerLine: 30 } }).setup.slateId).toBeUndefined();
    expect(fromDocJson({ ...j, metadata: { ...j.metadata, slate: 'xxx' } }).setup.slateId).toBeUndefined();
    expect(toDocJson([], { cellsPerLine: 32, linesPerPage: 18 }, 't').metadata).not.toHaveProperty('slate');
  });
});
