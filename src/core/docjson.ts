/**
 * 仕様書 2.2 のドキュメント構造（JSON）での保存・読み込み。
 * 仕様の metadata / pages に加えて、改行・改ページの区別を失わないよう
 * 内部のトークン列 stream も保存する（読み込み時は stream を優先）。
 */
import { isValidCell, NL, PB, type Token } from './cell';
import { layout, type Setup } from './layout';
import { findSlate } from './slate';

export interface DocJson {
  metadata: { title: string; cellsPerLine: number; linesPerPage: number; slate?: string };
  pages: { pageNumber: number; lines: number[][] }[];
  stream?: number[];
}

export function toDocJson(tokens: readonly Token[], setup: Setup, title: string): DocJson {
  const lay = layout(tokens, setup);
  return {
    metadata: {
      title, cellsPerLine: setup.cellsPerLine, linesPerPage: setup.linesPerPage,
      ...(setup.slateId ? { slate: setup.slateId } : {}),
    },
    pages: lay.pages.map((pg, pi) => ({
      pageNumber: pi + 1,
      lines: pg.map((ln) => ln.cells.map((k) => tokens[k])),
    })),
    stream: [...tokens],
  };
}

const posInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0;

export function fromDocJson(obj: unknown): { tokens: Token[]; setup: Setup; title: string } {
  if (!obj || typeof obj !== 'object') throw new Error('JSON の形式が正しくありません');
  const o = obj as Partial<DocJson>;
  const md = o.metadata;
  if (!md || !posInt(md.cellsPerLine) || !posInt(md.linesPerPage)) {
    throw new Error('metadata（cellsPerLine / linesPerPage）がありません');
  }
  const setup: Setup = { cellsPerLine: md.cellsPerLine, linesPerPage: md.linesPerPage };
  // 知らない点字器や、マス数の合わない点字器は捨てる
  const slate = findSlate(typeof md.slate === 'string' ? md.slate : undefined);
  if (slate && slate.cells === setup.cellsPerLine) setup.slateId = slate.id;
  const title = typeof md.title === 'string' ? md.title : '無題の点字文書';

  if (Array.isArray(o.stream)) {
    if (!o.stream.every((t) => t === NL || t === PB || isValidCell(t))) {
      throw new Error('stream に不正な値があります');
    }
    return { tokens: [...o.stream], setup, title };
  }
  if (!Array.isArray(o.pages)) throw new Error('pages がありません');
  const tokens: Token[] = [];
  o.pages.forEach((pg, pi) => {
    if (pi > 0) tokens.push(PB);
    if (!pg || !Array.isArray(pg.lines)) throw new Error(`${pi + 1} ページ目の lines がありません`);
    pg.lines.forEach((ln, li) => {
      if (li > 0) tokens.push(NL);
      if (!Array.isArray(ln) || !ln.every(isValidCell)) {
        throw new Error(`${pi + 1} ページ ${li + 1} 行目に不正な値があります`);
      }
      tokens.push(...ln);
    });
  });
  return { tokens, setup, title };
}
