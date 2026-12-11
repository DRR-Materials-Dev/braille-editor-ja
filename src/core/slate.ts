/**
 * 市販の点字器の一覧と、実測した寸法から下書きを印刷するための計算。
 *
 * 行数・マス数は販売ページの記載による（出どころは source）。
 * 点・マス・行の間隔（mm）はどの販売ページにも載っていないため、
 * 利用者が手元の点字器で測った値（MeasureInput）を使う。
 * 実物で測って確かめた点字器だけは measured を持ち、それをはじめの値にする。
 */

export type SlateGroup = 'standard' | 'small' | 'card' | 'large';

export interface Slate {
  id: string;
  /** 選択肢に出す名前 */
  name: string;
  group: SlateGroup;
  /** 1行のマス数 */
  cells: number;
  /** 点字器を動かさずに書ける行数（小型点字器では、この行数ごとに紙をずらす） */
  windowLines: number;
  /** 選んだときの1ページの行数（小型点字器は紙の行数。標準の B5 用紙は 18 行） */
  pageLines: number;
  /** 凸面（読む面）から書く点字器。下書きは反転しないのがふつう */
  writesRaised?: boolean;
  /** 行数・マス数の出どころ */
  source: string;
  /** 実物で測って確かめた寸法。まだ保存した寸法がないときのはじめの値にする */
  measured?: MeasureInput;
}

const NIMOCA = 'https://www.pioneergoods.co.jp/braille';

export const SLATES: readonly Slate[] = [
  { id: 's18', name: '標準型 S-18・Q-36（ニモカ）', group: 'standard', cells: 32, windowLines: 18, pageLines: 18, source: NIMOCA },
  { id: 'sf27', name: '標準型 SF-27 3行定規・片面（ニモカ）', group: 'standard', cells: 30, windowLines: 27, pageLines: 27, source: NIMOCA },
  { id: 'n632', name: 'N632 小型点字器（日本点字図書館）', group: 'small', cells: 32, windowLines: 6, pageLines: 18, source: 'https://yougu.nittento.or.jp/10321C',
    // 実物の N632 に合わせて印刷して測った値（2026-12-11）
    measured: { dot13: 4.2, dot14: 2.1, cellSpan: 158.2, cellCount: 31, lineSpan: 51.5, lineCount: 5 } },
  { id: 'p6', name: 'P-6・SP-6（ニモカ）', group: 'small', cells: 30, windowLines: 6, pageLines: 18, source: NIMOCA },
  { id: 'p12', name: '新型 P12（ニモカ）', group: 'small', cells: 30, windowLines: 12, pageLines: 18, source: NIMOCA },
  { id: 'n520', name: 'N520 小型点字器（日本点字図書館）', group: 'small', cells: 20, windowLines: 5, pageLines: 18, source: 'https://yougu.nittento.or.jp/10351' },
  { id: 'p4', name: 'P-4（ニモカ）', group: 'small', cells: 32, windowLines: 4, pageLines: 18, source: NIMOCA },
  { id: 'p3', name: 'P-3（ニモカ）', group: 'small', cells: 32, windowLines: 3, pageLines: 18, source: NIMOCA },
  { id: 'hagaki', name: 'ハガキ専用点字器 横書き（ニモカ）', group: 'card', cells: 25, windowLines: 9, pageLines: 9, source: NIMOCA },
  { id: 'daitenmaru', name: 'だいてん丸（L点字）', group: 'large', cells: 26, windowLines: 4, pageLines: 18, source: 'https://yougu.nittento.or.jp/10361C' },
  { id: 'totuten', name: 'トツテンくん（L点字・凸面書き）', group: 'large', cells: 26, windowLines: 4, pageLines: 18, writesRaised: true, source: 'https://www.lighthouse.or.jp/iccb/items/totuten/' },
];

export const GROUP_LABEL: Record<SlateGroup, string> = {
  standard: '標準型点字器',
  small: '小型点字器（紙の行数は 18 行。窓の行数ごとにずらす）',
  card: 'ハガキ用',
  large: 'L点字用',
};

export function findSlate(id: string | undefined): Slate | undefined {
  return id ? SLATES.find((s) => s.id === id) : undefined;
}

/** 選択肢・ステータスに出す短い説明 */
export function slateLabel(s: Slate): string {
  return s.windowLines < s.pageLines
    ? `${s.name}　${s.cells}マス・${s.windowLines}行ずつ`
    : `${s.name}　${s.cells}マス×${s.pageLines}行`;
}

// ---------- 実測の寸法 ----------

/** 利用者が物差しで測った値（mm、どれも点の中心から中心まで） */
export interface MeasureInput {
  /** A: 点①から点③まで（マスの縦。点の間隔2つ分） */
  dot13: number;
  /** B: 点①から点④まで（マスの横） */
  dot14: number;
  /** C: cellCount マス先の同じ位置の点までの長さ */
  cellSpan: number;
  cellCount: number;
  /** D: lineCount 行先の同じ位置の点までの長さ */
  lineSpan: number;
  lineCount: number;
}

/** 印刷に使う寸法（mm、中心から中心まで） */
export interface Measure {
  dotV: number;
  dotH: number;
  cellPitch: number;
  linePitch: number;
}

export function defaultMeasureInput(slate: Slate | undefined, cellsPerLine: number, linesPerPage: number): MeasureInput {
  if (slate?.measured) return { ...slate.measured };
  const cells = slate?.cells ?? cellsPerLine;
  const lines = slate ? Math.min(slate.windowLines, slate.pageLines) : linesPerPage;
  return {
    dot13: NaN, dot14: NaN,
    cellSpan: NaN, cellCount: Math.max(1, Math.min(10, cells - 1)),
    lineSpan: NaN, lineCount: Math.max(1, Math.min(5, lines - 1)),
  };
}

export function toMeasure(m: MeasureInput): Measure {
  return {
    dotV: m.dot13 / 2,
    dotH: m.dot14,
    cellPitch: m.cellSpan / m.cellCount,
    linePitch: m.lineSpan / m.lineCount,
  };
}

const ok = (v: number) => Number.isFinite(v) && v > 0;

/**
 * 寸法を確かめる。errors があるときは印刷しない。
 * warnings は JIS T 0921:2017 の範囲（標識などの点字の規格で、点字器の規格ではない）から外れたもの。
 * 点字器を渡し、入力がその点字器の実測済みの寸法（measured）と同じときは、warnings を出さない。
 */
export function checkMeasure(input: MeasureInput, slate?: Slate): { errors: string[]; warnings: string[]; measure?: Measure } {
  const errors: string[] = [];
  const need: [number, string][] = [
    [input.dot13, 'A（マスの縦）'], [input.dot14, 'B（マスの横）'],
    [input.cellSpan, 'C（マスの間隔）'], [input.lineSpan, 'D（行の間隔）'],
  ];
  for (const [v, name] of need) if (!ok(v)) errors.push(`${name}を 0 より大きい数で入れてください。`);
  if (!(Number.isInteger(input.cellCount) && input.cellCount >= 1)) errors.push('マスの数を 1 以上の整数で入れてください。');
  if (!(Number.isInteger(input.lineCount) && input.lineCount >= 1)) errors.push('行の数を 1 以上の整数で入れてください。');
  if (errors.length) return { errors, warnings: [] };

  const m = toMeasure(input);
  if (m.cellPitch <= m.dotH) errors.push('C から出したマスの間隔が、B（マスの横）より狭くなっています。測り直してください。');
  if (m.linePitch <= m.dotV * 2) errors.push('D から出した行の間隔が、A（マスの縦）より狭くなっています。測り直してください。');
  if (errors.length) return { errors, warnings: [] };

  const warnings: string[] = [];
  if (sameMeasureInput(input, slate?.measured)) return { errors, warnings, measure: m };
  const range = (v: number, lo: number, hi: number, name: string) => {
    if (v < lo - 1e-9 || v > hi + 1e-9) warnings.push(`${name} ${fmt(v)}mm は JIS T 0921 の範囲（${lo}〜${hi}mm）の外です。測り違いがないか確かめてください。`);
  };
  range(m.dotV, 2.2, 2.8, '点の縦の間隔');
  range(m.dotH, 2.0, 2.8, '点の横の間隔');
  range(m.cellPitch, 5.1, 6.8, 'マスの間隔');
  range(m.linePitch, 10.0, 15.0, '行の間隔');
  return { errors, warnings, measure: m };
}

function sameMeasureInput(a: MeasureInput, b: MeasureInput | undefined): boolean {
  return !!b && (Object.keys(b) as (keyof MeasureInput)[]).every((k) => a[k] === b[k]);
}

export const fmt = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

// ---------- 印刷の配置 ----------

export type PaperId = 'B5' | 'A4' | 'hagaki';
export const PAPERS: Record<PaperId, { name: string; w: number; h: number }> = {
  B5: { name: 'B5（182×257mm）', w: 182, h: 257 },
  A4: { name: 'A4（210×297mm）', w: 210, h: 297 },
  hagaki: { name: 'ハガキ（100×148mm）', w: 100, h: 148 },
};

export interface SheetOptions {
  paper: PaperId;
  /** 左右反転（凹面から書くときの向き） */
  mirror: boolean;
  /** 読む面で見て、紙の左端から1マス目の点①の中心まで（mm） */
  left: number;
  /** 紙の上端から1行目の点①の中心まで（mm） */
  top: number;
}

/** 点の位置（mm）。dot は 1〜6 */
export interface DotPos { x: number; y: number }

/**
 * line 行目・col マス目（どちらも 0 始まり）の点 dot の、印刷した紙の上での位置。
 * 反転のときは紙の幅で左右を写す（紙を裏返して見た位置と同じになる）。
 */
export function dotPosition(line: number, col: number, dot: number, m: Measure, o: SheetOptions): DotPos {
  const right = dot >= 4 ? 1 : 0;
  const row = (dot - 1) % 3;
  const x = o.left + col * m.cellPitch + right * m.dotH;
  const y = o.top + line * m.linePitch + row * m.dotV;
  return { x: o.mirror ? PAPERS[o.paper].w - x : x, y };
}

/** マスの中心の x（読みの文字を置く位置） */
export function cellCenterX(col: number, m: Measure, o: SheetOptions): number {
  const x = o.left + col * m.cellPitch + m.dotH / 2;
  return o.mirror ? PAPERS[o.paper].w - x : x;
}

/** 点字が紙に収まるか。収まらないときは理由を返す */
export function sheetProblem(cells: number, lines: number, m: Measure, o: SheetOptions): string | null {
  const p = PAPERS[o.paper];
  if (o.left < 0 || o.top < 0) return '余白は 0 以上にしてください。';
  const width = o.left + (cells - 1) * m.cellPitch + m.dotH;
  const height = o.top + (lines - 1) * m.linePitch + 2 * m.dotV;
  if (width > p.w) return `${cells}マスが用紙の幅に入りません（右端が ${fmt(width)}mm、用紙は ${p.w}mm）。余白か用紙を変えてください。`;
  if (height > p.h) return `${lines}行が用紙の高さに入りません（下端が ${fmt(height)}mm、用紙は ${p.h}mm）。余白か用紙を変えてください。`;
  return null;
}
