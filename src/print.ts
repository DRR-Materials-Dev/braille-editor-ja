/**
 * 点字器の実寸に合わせた下書きの印刷。
 * 寸法は利用者の実測値（点字器ごとにブラウザへ保存）を使う。
 * まだ保存していないときは、点字器に実測済みの寸法（measured）があればそれを入れておく。
 */
import type { Token } from './core/cell';
import type { Layout, Setup } from './core/layout';
import type { Reading } from './core/reverse';
import {
  cellCenterX, checkMeasure, defaultMeasureInput, dotPosition, findSlate, fmt, PAPERS, sheetProblem,
  type Measure, type MeasureInput, type PaperId, type SheetOptions, type Slate,
} from './core/slate';

const MEASURE_KEY = 'braille-editor:slate-mm:v1';
const OPTIONS_KEY = 'braille-editor:print:v1';

export interface PrintDoc {
  title: string;
  setup: Setup;
  tokens: Token[];
  lay: Layout;
  readings: (Reading | null)[];
}

interface PrintOptions extends SheetOptions {
  /** 空いている点の位置も薄く印刷する */
  guide: boolean;
  /** 読み（カタカナ）を添える */
  reading: boolean;
}

const DEFAULT_OPTIONS: PrintOptions = { paper: 'B5', mirror: true, left: 8, top: 15, guide: true, reading: false };

/**
 * ブラウザに保存する印刷のしかた。左右反転だけは点字器ごとに持つ
 * （凸面から書く点字器で外した反転が、ほかの点字器に移らないように）。
 * 古い版が保存した全体の mirror は使わない。
 */
interface StoredOptions extends Omit<PrintOptions, 'mirror'> {
  mirrorBySlate?: Record<string, boolean>;
}

/** 左右反転のはじめの値。凸面から書く点字器では反転しない */
const defaultMirror = (slate: Slate | undefined) => !slate?.writesRaised;

function loadJson<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}
function saveJson(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 容量超過などは無視 */ }
}

/** 寸法の保存先のキー。点字器を選んでいないときは「用紙」 */
const measureKey = (setup: Setup) => findSlate(setup.slateId)?.id ?? 'paper';

// ---------- 描画（SVG、単位は mm） ----------
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
const DOT_R = 0.7;
const GUIDE_R = 0.25;

function svgOpen(paper: PaperId) {
  const p = PAPERS[paper];
  return `<svg class="sheet" xmlns="http://www.w3.org/2000/svg" width="${p.w}mm" height="${p.h}mm" viewBox="0 0 ${p.w} ${p.h}">`;
}

function cellSvg(value: number, line: number, col: number, m: Measure, o: PrintOptions): string {
  let s = '';
  for (let dot = 1; dot <= 6; dot++) {
    const on = (value & (1 << (dot - 1))) !== 0;
    if (!on && !o.guide) continue;
    const p = dotPosition(line, col, dot, m, o);
    s += on
      ? `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${DOT_R}" fill="#000"/>`
      : `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${GUIDE_R}" fill="#aaa"/>`;
  }
  return s;
}

function headerSvg(text: string, o: PrintOptions): string {
  if (o.top < 8) return '';
  const w = PAPERS[o.paper].w;
  return `<text x="${n(w - 5)}" y="5" font-size="2.6" text-anchor="end" fill="#666">${esc(text)}</text>`;
}

/** 小型点字器の「ずらす位置」の線（行と行の間） */
function shiftLineSvg(line: number, m: Measure, o: PrintOptions, cells: number): string {
  const w = PAPERS[o.paper].w;
  // 次の行の点①の少し上（前の行に添えた読みの文字と重ならないように）
  const gap = m.linePitch - 2 * m.dotV;
  const y = o.top + line * m.linePitch - Math.max(DOT_R + 0.6, gap * 0.25);
  const x1 = o.left - 3;
  const x2 = o.left + (cells - 1) * m.cellPitch + m.dotH + 3;
  const [a, b] = o.mirror ? [w - x2, w - x1] : [x1, x2];
  return `<line x1="${n(a)}" y1="${n(y)}" x2="${n(b)}" y2="${n(y)}" stroke="#888" stroke-width="0.2" stroke-dasharray="1.5 1"/>`;
}

function documentSvg(doc: PrintDoc, m: Measure, o: PrintOptions, slate: Slate | undefined): string {
  const N = doc.setup.cellsPerLine;
  const L = doc.setup.linesPerPage;
  const win = slate && slate.windowLines < L ? slate.windowLines : 0;
  const pages = doc.lay.pages;
  let h = '';
  pages.forEach((page, pi) => {
    h += svgOpen(o.paper);
    h += headerSvg(`${doc.title}　${pi + 1} / ${pages.length}${o.mirror ? '　左右反転' : ''}`, o);
    for (let l = 0; l < L; l++) {
      if (win && l > 0 && l % win === 0) h += shiftLineSvg(l, m, o, N);
      const ln = page[l];
      for (let c = 0; c < N; c++) {
        const k = ln?.cells[c];
        const v = k === undefined ? 0 : doc.tokens[k];
        h += cellSvg(v, l, c, m, o);
        const r = k === undefined ? null : doc.readings[k];
        if (o.reading && r && v) {
          const y = o.top + l * m.linePitch + 2 * m.dotV + 2.6;
          h += `<text x="${n(cellCenterX(c, m, o))}" y="${n(y)}" font-size="2" text-anchor="middle" fill="#555">${esc(r.label)}</text>`;
        }
      }
    }
    h += '</svg>';
  });
  return h;
}

/** 試し印刷：100mm の物差しと、点字器の窓1つ分のマス目 */
function testSvg(setup: Setup, m: Measure, o: PrintOptions, slate: Slate | undefined): string {
  const p = PAPERS[o.paper];
  const N = setup.cellsPerLine;
  let h = svgOpen(o.paper);
  // 物差し（上と左）。反転させない
  const rx = 10, ry = 8, len = Math.min(100, p.w - 20, p.h - 20);
  h += `<line x1="${rx}" y1="${ry}" x2="${rx + len}" y2="${ry}" stroke="#000" stroke-width="0.2"/>`;
  h += `<line x1="${ry}" y1="${rx}" x2="${ry}" y2="${rx + len}" stroke="#000" stroke-width="0.2"/>`;
  for (let i = 0; i <= len; i++) {
    const t = i % 10 === 0 ? 3 : i % 5 === 0 ? 2 : 1;
    h += `<line x1="${rx + i}" y1="${ry}" x2="${rx + i}" y2="${ry + t}" stroke="#000" stroke-width="0.15"/>`;
    h += `<line x1="${ry}" y1="${rx + i}" x2="${ry + t}" y2="${rx + i}" stroke="#000" stroke-width="0.15"/>`;
  }
  h += `<text x="${rx + len}" y="${ry + 6}" font-size="2.6" text-anchor="end">${len}mm</text>`;
  h += `<text x="${ry + 4}" y="${rx + len}" font-size="2.6">${len}mm</text>`;
  const info = [
    `物差しを測って ${len}mm なら、拡大・縮小なしで印刷できています。`,
    `点の縦 ${fmt(m.dotV)}・横 ${fmt(m.dotH)}・マス ${fmt(m.cellPitch)}・行 ${fmt(m.linePitch)}mm（中心から中心）${o.mirror ? '・左右反転' : ''}`,
    slate ? slate.name : `${N}マス×${setup.linesPerPage}行`,
  ];
  info.forEach((t, i) => { h += `<text x="${rx + 6}" y="${ry + 12 + i * 4}" font-size="2.6">${esc(t)}</text>`; });
  // 全部の点の位置を出したマス目（点字器に重ねて確かめる）。縦の物差しの下に置く
  const top = Math.max(o.top, rx + len + 8);
  const fit = Math.floor((p.h - top - 2 * m.dotV - 3) / m.linePitch) + 1;
  const lines = Math.max(0, Math.min(slate ? slate.windowLines : setup.linesPerPage, setup.linesPerPage, 6, fit));
  const oo: PrintOptions = { ...o, top, guide: false };
  for (let l = 0; l < lines; l++) {
    for (let c = 0; c < N; c++) {
      for (let dot = 1; dot <= 6; dot++) {
        const d = dotPosition(l, c, dot, m, oo);
        h += `<circle cx="${n(d.x)}" cy="${n(d.y)}" r="${DOT_R}" fill="none" stroke="#000" stroke-width="0.15"/>`;
      }
    }
  }
  h += '</svg>';
  return h;
}

// ---------- 印刷の実行 ----------
function runPrint(svg: string, paper: PaperId) {
  const p = PAPERS[paper];
  let root = document.getElementById('print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'print-root';
    document.body.append(root);
  }
  root.innerHTML = svg;
  let style = document.getElementById('print-page-style');
  if (!style) {
    style = document.createElement('style');
    style.id = 'print-page-style';
    document.head.append(style);
  }
  style.textContent = `@page { size: ${p.w}mm ${p.h}mm; margin: 0; }`;
  const cleanup = () => {
    root!.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}

// ---------- ダイアログ ----------
export function setupPrintDialog(getDoc: () => PrintDoc, onClose: () => void, onPrintDocument: (mirror: boolean) => void) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const dlg = $<HTMLDialogElement>('dlg-print');
  const slateEl = $<HTMLElement>('print-slate');
  const num = (id: string) => $<HTMLInputElement>(id);
  const f = {
    dot13: num('m-dot13'), dot14: num('m-dot14'),
    cellSpan: num('m-cellspan'), cellCount: num('m-cellcount'),
    lineSpan: num('m-linespan'), lineCount: num('m-linecount'),
  };
  const paper = $<HTMLSelectElement>('p-paper');
  const mirror = $<HTMLInputElement>('p-mirror');
  const left = num('p-left');
  const top = num('p-top');
  const guide = $<HTMLInputElement>('p-guide');
  const reading = $<HTMLInputElement>('p-reading');
  const result = $<HTMLElement>('m-result');
  const msg = $<HTMLElement>('print-msg');

  const readInput = (): MeasureInput => ({
    dot13: f.dot13.valueAsNumber, dot14: f.dot14.valueAsNumber,
    cellSpan: f.cellSpan.valueAsNumber, cellCount: f.cellCount.valueAsNumber,
    lineSpan: f.lineSpan.valueAsNumber, lineCount: f.lineCount.valueAsNumber,
  });
  const readOptions = (): PrintOptions => ({
    paper: paper.value as PaperId, mirror: mirror.checked,
    left: left.valueAsNumber, top: top.valueAsNumber,
    guide: guide.checked, reading: reading.checked,
  });
  const setNum = (el: HTMLInputElement, v: number) => { el.value = Number.isFinite(v) ? String(v) : ''; };

  /** 入力を確かめ、結果を表示する。印刷できるときは寸法を返す */
  function validate(): Measure | null {
    const doc = getDoc();
    const c = checkMeasure(readInput(), findSlate(doc.setup.slateId));
    msg.className = 'print-msg';
    if (!c.measure) {
      result.textContent = '';
      msg.textContent = c.errors.join(' ');
      msg.classList.add('error');
      return null;
    }
    const m = c.measure;
    result.textContent = `点の縦 ${fmt(m.dotV)}mm ／ 点の横 ${fmt(m.dotH)}mm ／ マス ${fmt(m.cellPitch)}mm ／ 行 ${fmt(m.linePitch)}mm`;
    const o = readOptions();
    if (!Number.isFinite(o.left) || !Number.isFinite(o.top)) {
      msg.textContent = '余白を数で入れてください。';
      msg.classList.add('error');
      return null;
    }
    const problem = sheetProblem(doc.setup.cellsPerLine, doc.setup.linesPerPage, m, o);
    if (problem) {
      msg.textContent = problem;
      msg.classList.add('error');
      return null;
    }
    msg.textContent = c.warnings.join(' ');
    return m;
  }

  function persist() {
    const doc = getDoc();
    const all = loadJson<Record<string, MeasureInput>>(MEASURE_KEY) ?? {};
    all[measureKey(doc.setup)] = readInput();
    saveJson(MEASURE_KEY, all);
    const { mirror: m, ...rest } = readOptions();
    const prev = loadJson<StoredOptions>(OPTIONS_KEY);
    const mirrorBySlate = { ...prev?.mirrorBySlate, [measureKey(doc.setup)]: m };
    saveJson(OPTIONS_KEY, { ...rest, mirrorBySlate } satisfies StoredOptions);
  }

  function open() {
    const doc = getDoc();
    const slate = findSlate(doc.setup.slateId);
    slateEl.textContent = slate
      ? `点字器：${slate.name}（${doc.setup.cellsPerLine}マス×${doc.setup.linesPerPage}行）`
      : `点字器を選んでいません（${doc.setup.cellsPerLine}マス×${doc.setup.linesPerPage}行）。寸法は「用紙」として保存します。`;
    const stored = loadJson<Record<string, MeasureInput>>(MEASURE_KEY)?.[measureKey(doc.setup)];
    // JSON では NaN が null になるので、数でないものは空欄に戻す
    const mi = stored ?? defaultMeasureInput(slate, doc.setup.cellsPerLine, doc.setup.linesPerPage);
    for (const k of Object.keys(mi) as (keyof MeasureInput)[]) if (typeof mi[k] !== 'number') mi[k] = NaN;
    const saved = !!checkMeasure(mi).measure;
    setNum(f.dot13, mi.dot13); setNum(f.dot14, mi.dot14);
    setNum(f.cellSpan, mi.cellSpan); setNum(f.cellCount, mi.cellCount);
    setNum(f.lineSpan, mi.lineSpan); setNum(f.lineCount, mi.lineCount);
    const storedOpt = loadJson<Partial<StoredOptions> & { mirror?: unknown }>(OPTIONS_KEY);
    const { mirror: _oldMirror, mirrorBySlate, ...storedRest } = storedOpt ?? {};
    const po = { ...DEFAULT_OPTIONS, ...storedRest };
    if (!(po.paper in PAPERS)) po.paper = DEFAULT_OPTIONS.paper;
    paper.value = po.paper;
    const savedMirror = mirrorBySlate?.[measureKey(doc.setup)];
    mirror.checked = typeof savedMirror === 'boolean' ? savedMirror : defaultMirror(slate);
    setNum(left, po.left); setNum(top, po.top);
    guide.checked = po.guide;
    reading.checked = po.reading;
    if (slate?.group === 'card' && !saved) paper.value = 'hagaki';
    validate();
    if (!saved) msg.textContent = 'はじめに、手元の点字器で測った長さを入れてください。';
    dlg.showModal();
    // タブレットでは入力欄にフォーカスすると文字キーボードが開いて画面をふさぐので、× に置く
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    (coarse ? $<HTMLButtonElement>('btn-print-x') : saved ? $<HTMLButtonElement>('btn-print-go') : f.dot13).focus();
  }

  function doPrint(test: boolean) {
    const m = validate();
    if (!m) return;
    persist();
    const doc = getDoc();
    const o = readOptions();
    const slate = findSlate(doc.setup.slateId);
    const svg = test ? testSvg(doc.setup, m, o, slate) : documentSvg(doc, m, o, slate);
    dlg.close();
    if (!test) onPrintDocument(o.mirror);
    runPrint(svg, o.paper);
  }

  dlg.addEventListener('input', () => validate());
  // タブレットには Esc がないので、× ボタンと、ダイアログの外のタップでも閉じる
  $('btn-print-x').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) dlg.close();
  });
  dlg.addEventListener('close', () => { persist(); onClose(); });
  $('btn-print-test').addEventListener('click', () => doPrint(true));
  $('btn-print-go').addEventListener('click', () => doPrint(false));

  return { open };
}
