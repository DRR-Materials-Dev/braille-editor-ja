/**
 * レイアウト（仕様書 3.2）: トークン列を「ページ → 行 → マス」に割り付ける。
 *  - 1行 cellsPerLine マス、1ページ linesPerPage 行
 *  - ワードラップ: 単語（空白から空白まで）が行末に収まらなければ次の行へ送る
 *  - 1行より長い単語は分割するが、前置符（数符・濁音符など）の直後では切らない
 *  - 行数が上限に達したら次のページへ
 *  - 行末にあふれた空白は次の行の頭に出さない（ぶら下げ）
 */
import { NL, PB, SIGN, type Token } from './cell';

export interface Setup {
  cellsPerLine: number;
  linesPerPage: number;
  /** 合わせる点字器（slate.ts の SLATES の id）。割り付けには使わない */
  slateId?: string;
}

export interface Pos {
  page: number;
  line: number;
  /** 0 始まり。cellsPerLine と等しいときは行末 */
  col: number;
}

export interface LayoutLine {
  /** この行に置かれたマスのトークン番号（col 順） */
  cells: number[];
  /** 行末をクリックしたときのカーソル位置（トークン番号） */
  endIndex: number;
  /** 強制改行で終わる行 */
  nl: boolean;
  /** 強制改ページで終わる行 */
  pb: boolean;
}

export interface Layout {
  pages: LayoutLine[][];
  /** カーソル位置 i（トークン i の直前）の画面上の位置。長さ tokens.length + 1 */
  pos: Pos[];
}

const PREFIXES = new Set<number>([
  SIGN.NUMBER, SIGN.FOREIGN, SIGN.CAPITAL, SIGN.DAKUTEN, SIGN.YOON,
  SIGN.YOON_DAKU, SIGN.YOON_HANDAKU, SIGN.TSUNAGI,
]);

export function layout(tokens: readonly Token[], setup: Setup): Layout {
  const N = Math.max(1, Math.floor(setup.cellsPerLine));
  const L = Math.max(1, Math.floor(setup.linesPerPage));
  const pages: LayoutLine[][] = [];
  const pos: Pos[] = new Array(tokens.length + 1);
  let page: LayoutLine[] = [];
  let line: LayoutLine | null = null;
  let newPage = true;
  /** 「次に始まる行の先頭」に位置を決める保留中のトークン */
  let pending: number[] = [];

  const startLine = (startIndex: number): LayoutLine => {
    if (newPage || page.length >= L) {
      page = [];
      pages.push(page);
      newPage = false;
    }
    const ln: LayoutLine = { cells: [], endIndex: startIndex, nl: false, pb: false };
    page.push(ln);
    const at: Pos = { page: pages.length - 1, line: page.length - 1, col: 0 };
    for (const k of pending) pos[k] = at;
    pending = [];
    line = ln;
    return ln;
  };
  const current = (startIndex: number): LayoutLine => line ?? startLine(startIndex);
  const here = (ln: LayoutLine): Pos => ({ page: pages.length - 1, line: page.length - 1, col: ln.cells.length });
  const place = (ln: LayoutLine, k: number) => {
    pos[k] = here(ln);
    ln.cells.push(k);
    ln.endIndex = k + 1;
  };

  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];

    if (t === NL) {
      const ln = current(i);
      pos[i] = here(ln);
      ln.nl = true;
      ln.endIndex = i;
      line = null;
      i++;
      continue;
    }

    if (t === PB) {
      // ページが行で埋まっていれば、空の行を作らずに次のページから始める
      const ln: LayoutLine | null = line ?? (page.length < L ? startLine(i) : null);
      if (ln) {
        pos[i] = here(ln);
        ln.pb = true;
        ln.endIndex = i;
        line = null;
      } else {
        pending.push(i);
      }
      newPage = true;
      i++;
      continue;
    }

    if (t === 0) {
      const ln = current(i);
      if (ln.cells.length < N) {
        place(ln, i);
      } else {
        // 行末にあふれた空白はぶら下げて、次の行の頭には出さない
        pos[i] = here(ln);
        ln.endIndex = i;
        line = null;
      }
      i++;
      continue;
    }

    // 単語: 空白・改行・改ページ以外のマスが続く範囲
    let j = i;
    while (j < tokens.length && tokens[j] > 0) j++;
    const len = j - i;

    let ln = current(i);
    if (ln.cells.length > 0 && ln.cells.length + len > N && len <= N) {
      line = null;
      ln = startLine(i);
    }
    for (let k = i; k < j; k++) {
      if (ln.cells.length >= N) {
        // 1行に収まらない単語の分割。前置符で行が終わらないよう、前置符を次の行へ送る
        const carry: number[] = [];
        while (ln.cells.length > 1) {
          const last = ln.cells[ln.cells.length - 1];
          if (last >= i && PREFIXES.has(tokens[last])) carry.unshift(ln.cells.pop()!);
          else break;
        }
        if (carry.length) ln.endIndex = carry[0];
        line = null;
        ln = startLine(carry.length ? carry[0] : k);
        for (const c of carry) place(ln, c);
      }
      place(ln, k);
    }
    i = j;
  }

  pos[tokens.length] = here(current(tokens.length));
  return { pages, pos };
}

/** 画面上の (ページ, 行, マス) からカーソル位置（トークン番号）を求める */
export function indexAt(lay: Layout, page: number, line: number, col: number): number {
  const pg = lay.pages[page];
  if (!pg) return lay.pos.length - 1;
  if (line >= pg.length) return pg[pg.length - 1].endIndex;
  const ln = pg[line];
  return col < ln.cells.length ? ln.cells[col] : ln.endIndex;
}
