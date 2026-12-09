/**
 * BES 形式（点字編集システムの .bes）の書き出し
 *
 * 公開された仕様書はない。BES を読み書きする Rust のライブラリ momors-braille-format
 * （bes.rs）の書き方をもとに、T・エディタ3（ver.9.88.2a）で作った 1ページの実ファイルと
 * 照らし合わせて直した。点字編集システム本体で作ったファイルとは照らし合わせていない。
 *
 *  - 0x000〜0x1FF  ヘッダー 512 バイト（空白 0x20 で埋める）
 *      0x00 "%BET400%"  0x08 作成日 "YYYY/MM/DD"  0x14 "E0"（意味は不明。実ファイルどおり）
 *      0x16 1行のマス数 + 1（2桁）  0x18 1ページの行数（2桁）
 *      0x1A〜0x1F ページ数 - 1（右寄せ。1ページの実ファイルでは "     0"。
 *                 2ページ以上の実ファイルでは未確認）
 *  - 0x200〜0x3FF  拡張ヘッダー 512 バイト（FF FF FF 'T' の後は空白）
 *  - 0x400         0xFF 1バイト
 *  - ページごとに: 長さ（2バイト、リトルエンディアン、この2バイトを含む）+ 0xFD + 本文
 *      マス = 0xA0 + マスの値（1の点=bit0 … 6の点=bit5。このソフトと同じ並び）
 *      行末: どの行も 0xFE で終わる。改行で終わる行は、その前に 0x0D を付ける
 *            行末の空白は、改行で終わる行では省き、折り返しの行では語の区切りとして残す
 *      ページは 1ページの行数まで必ず書き、余った行は 0xFE だけにする
 *  - 最後に 0xFF
 */
import type { Token } from './cell';
import { layout, type Setup } from './layout';

const HEADER_SIZE = 512;
const PAGE_MARK = 0xfd;
const LINE_END = 0xfe;
const CR = 0x0d;
const EOF_MARK = 0xff;
const CELL_BASE = 0xa0;

export interface BesOptions {
  /** ヘッダーに書く作成日（既定: 今日） */
  date?: Date;
}

function putAscii(buf: Uint8Array, at: number, s: string) {
  for (let i = 0; i < s.length; i++) buf[at + i] = s.charCodeAt(i);
}

function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
}

/** BES のヘッダーに書けない設定なら、その理由を返す */
export function besSetupProblem(setup: Setup): string | null {
  if (setup.cellsPerLine + 1 > 99) return 'BES 形式では 1行のマス数を 98 マスまでにしてください。';
  if (setup.linesPerPage > 99) return 'BES 形式では 1ページの行数を 99 行までにしてください。';
  return null;
}

export function exportBes(tokens: readonly Token[], setup: Setup, opts: BesOptions = {}): Uint8Array<ArrayBuffer> {
  const problem = besSetupProblem(setup);
  if (problem) throw new Error(problem);
  const lay = layout(tokens, setup);
  // 改行でページがちょうど埋まると、カーソルを置くための空の行だけのページが最後にできる。それは書かない
  const laid = lay.pages.slice();
  const tail = laid[laid.length - 1];
  if (laid.length > 1 && tail.length === 1 && tail[0].cells.length === 0 && !tail[0].nl && !tail[0].pb) laid.pop();

  const pages: number[][] = laid.map((page, pi) => {
    const body: number[] = [PAGE_MARK];
    const lastPage = pi === laid.length - 1;
    page.forEach((ln, li) => {
      const cells = ln.cells.map((k) => tokens[k]);
      // 文書の最後の行は、中身があれば段落の終わりとして 0x0D を付ける（空ならカーソル用の行なので付けない）
      const docEnd = lastPage && li === page.length - 1 && cells.length > 0;
      const hard = ln.nl || ln.pb || docEnd;
      // 改行で終わる行の行末の空白は書かない。折り返しの行では語の区切りなので残す
      if (hard) while (cells.length && cells[cells.length - 1] === 0) cells.pop();
      for (const c of cells) body.push(CELL_BASE + c);
      if (hard) body.push(CR);
      body.push(LINE_END);
    });
    for (let n = page.length; n < setup.linesPerPage; n++) body.push(LINE_END);
    return body;
  });

  const header = new Uint8Array(HEADER_SIZE * 2).fill(0x20);
  putAscii(header, 0x00, '%BET400%');
  putAscii(header, 0x08, ymd(opts.date ?? new Date()));
  putAscii(header, 0x14, 'E0');
  putAscii(header, 0x16, String(setup.cellsPerLine + 1).padStart(2, '0'));
  putAscii(header, 0x18, String(setup.linesPerPage).padStart(2, '0'));
  putAscii(header, 0x1a, String(Math.max(0, pages.length - 1)).padStart(6, ' '));
  header.set([0xff, 0xff, 0xff, 0x54], HEADER_SIZE); // 拡張ヘッダー

  const out: number[] = [...header, EOF_MARK];
  for (const body of pages) {
    const size = body.length + 2;
    if (size > 0xffff) throw new Error('1ページの大きさが BES 形式の上限を超えました。');
    out.push(size & 0xff, size >> 8, ...body);
  }
  out.push(EOF_MARK);
  return new Uint8Array(out);
}
