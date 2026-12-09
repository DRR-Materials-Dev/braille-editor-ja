/**
 * BSE 形式の入出力（仕様書 4 章）
 *  - 文字コード Shift_JIS（本文は NABCC = ASCII のみ）
 *  - 改行 CR+LF、改ページ FF(0x0C)+CR+LF
 *  - 1行目にヘッダー "BSE01 <マス数> <行数>"（出力時に付けるかは選べる）
 */
import { NL, PB, type Token } from './cell';
import { layout, type Setup } from './layout';
import { cellToNabcc, nabccToCell } from './nabcc';

export interface ExportOptions {
  /** 1行目にヘッダーを付ける（既定: true） */
  header?: boolean;
}

export function exportBseText(tokens: readonly Token[], setup: Setup, opts: ExportOptions = {}): string {
  const lay = layout(tokens, setup);
  let s = opts.header === false ? '' : `BSE01 ${setup.cellsPerLine} ${setup.linesPerPage}\r\n`;
  for (const page of lay.pages) {
    for (const ln of page) {
      s += ln.cells.map((k) => cellToNabcc(tokens[k])).join('').replace(/ +$/, '') + '\r\n';
    }
    s += '\f\r\n';
  }
  return s;
}

export function exportBse(tokens: readonly Token[], setup: Setup, opts: ExportOptions = {}): Uint8Array<ArrayBuffer> {
  const s = exportBseText(tokens, setup, opts);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i); // NABCC は ASCII なので Shift_JIS と同じバイト
  return bytes;
}

export interface ImportResult {
  tokens: Token[];
  /** ヘッダーがあったときのページ設定 */
  setup?: Setup;
  warnings: string[];
}

const HEADER_RE = /^﻿?BSE\w*[ \t]+(\d+)[ \t]+(\d+)[^\r\n\f]*(?:\r\n|\r|\n)?/i;

export function decodeBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('shift_jis').decode(bytes);
  } catch {
    return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  }
}

export function importBseText(src: string): ImportResult {
  const warnings: string[] = [];
  let text = src;
  let setup: Setup | undefined;

  const m = text.match(HEADER_RE);
  if (m) {
    const cellsPerLine = Number(m[1]);
    const linesPerPage = Number(m[2]);
    if (cellsPerLine > 0 && linesPerPage > 0) setup = { cellsPerLine, linesPerPage };
    text = text.slice(m[0].length);
  }

  const tokens: Token[] = [];
  const chunks = text.split('\f');
  const bad = new Set<string>();
  chunks.forEach((chunk, pi) => {
    let c = chunk;
    if (pi > 0) c = c.replace(/^(?:\r\n|\r|\n)/, '');
    c = c.replace(/(?:\r\n|\r|\n)$/, '');
    if (pi > 0 && pi === chunks.length - 1 && c === '') return; // 最後の改ページの後ろは空
    if (pi > 0) tokens.push(PB);
    c.split(/\r\n|\r|\n/).forEach((lineText, li) => {
      if (li > 0) tokens.push(NL);
      for (const ch of lineText.replace(/ +$/, '')) {
        const v = nabccToCell(ch);
        if (v < 0) bad.add(ch);
        else tokens.push(v);
      }
    });
  });
  if (bad.size) warnings.push(`NABCC として読めない文字を読み飛ばしました: ${[...bad].join(' ')}`);
  return { tokens, setup, warnings };
}

export function importBse(bytes: Uint8Array): ImportResult {
  return importBseText(decodeBytes(bytes));
}
