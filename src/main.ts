import './style.css';
import { describeCell, NL, PB, type Token } from './core/cell';
import { decodeBytes, exportBse, importBse } from './core/bse';
import { besSetupProblem, exportBes } from './core/bes';
import { fromDocJson, toDocJson } from './core/docjson';
import { textToBraille } from './core/kana';
import { indexAt, layout, type Layout, type Setup } from './core/layout';
import { readTokens, type Reading } from './core/reverse';
import { findSlate, GROUP_LABEL, SLATES, slateLabel, type SlateGroup } from './core/slate';
import { setupPrintDialog } from './print';
import { APP_VERSION } from './version';

type ViewMode = 'braille' | 'kana' | 'both';
type InputMode = 'six' | 'kana';

const STORAGE_KEY = 'braille-editor:v1';
const DEFAULT_TITLE = '無題の点字文書';

const state = {
  title: DEFAULT_TITLE,
  tokens: [] as Token[],
  cursor: 0,
  insert: true,
  setup: { cellsPerLine: 32, linesPerPage: 18 } as Setup,
  view: 'both' as ViewMode,
  /** 裏から見る（点字器の下板と同じ、左右反転の表示） */
  mirror: false,
  /** 画面キーを出すか。null は「指で操作する画面なら出す」 */
  pad: null as boolean | null,
  input: 'six' as InputMode,
  bseHeader: true,
};

let lay: Layout = layout([], state.setup);
let readings: (Reading | null)[] = [];

// ---------- DOM ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const editor = $<HTMLDivElement>('editor');
const statusEl = $<HTMLElement>('status');
const announceEl = $<HTMLDivElement>('announce');
const messageEl = $<HTMLDivElement>('message');
const kanaBar = $<HTMLDivElement>('kana-bar');
const kanaInput = $<HTMLInputElement>('inp-kana');
const selInput = $<HTMLSelectElement>('sel-input');
const selView = $<HTMLSelectElement>('sel-view');
const chkMirror = $<HTMLInputElement>('chk-mirror');
const touchPad = $<HTMLDivElement>('touch-pad');
const padDotsEl = $<HTMLDivElement>('pad-dots');
const padPreview = $<HTMLDivElement>('pad-preview');
const padInsert = $<HTMLButtonElement>('pad-insert');
const btnPad = $<HTMLButtonElement>('btn-pad');
/** 指で操作する画面（タブレットなど） */
const COARSE = window.matchMedia('(pointer: coarse)').matches;
const selSetup = $<HTMLSelectElement>('sel-setup');
const chkHeader = $<HTMLInputElement>('chk-header');
const inpTitle = $<HTMLInputElement>('inp-title');
const fileOpen = $<HTMLInputElement>('file-open');
const fileText = $<HTMLInputElement>('file-text');

// ---------- 履歴（元に戻す / やり直し） ----------
interface Snapshot { tokens: Token[]; cursor: number }
const undoStack: Snapshot[] = [];
const redoStack: Snapshot[] = [];
const UNDO_LIMIT = 300;

function pushUndo() {
  undoStack.push({ tokens: state.tokens.slice(), cursor: state.cursor });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  redoStack.length = 0;
}
function undo() {
  const s = undoStack.pop();
  if (!s) return;
  redoStack.push({ tokens: state.tokens, cursor: state.cursor });
  state.tokens = s.tokens;
  state.cursor = s.cursor;
  render();
}
function redo() {
  const s = redoStack.pop();
  if (!s) return;
  undoStack.push({ tokens: state.tokens, cursor: state.cursor });
  state.tokens = s.tokens;
  state.cursor = s.cursor;
  render();
}

// ---------- 編集操作 ----------
function insertTokens(items: Token[]) {
  if (!items.length) return;
  pushUndo();
  for (const t of items) {
    const at = state.tokens[state.cursor];
    if (!state.insert && t >= 0 && at !== undefined && at >= 0) state.tokens[state.cursor] = t;
    else state.tokens.splice(state.cursor, 0, t);
    state.cursor++;
  }
  render();
}
function deleteBackward() {
  if (state.cursor === 0) return;
  pushUndo();
  state.tokens.splice(state.cursor - 1, 1);
  state.cursor--;
  render();
}
function deleteForward() {
  if (state.cursor >= state.tokens.length) return;
  pushUndo();
  state.tokens.splice(state.cursor, 1);
  render();
}
function setCursor(i: number) {
  state.cursor = Math.max(0, Math.min(state.tokens.length, i));
  render();
  announceCursor();
}

/** 全ページの行を通しで並べたときの位置で上下移動する */
function moveVertical(delta: number) {
  const p = lay.pos[state.cursor];
  const flat: [number, number][] = [];
  lay.pages.forEach((pg, pi) => pg.forEach((_, li) => flat.push([pi, li])));
  const g = flat.findIndex(([pi, li]) => pi === p.page && li === p.line);
  const target = flat[g + delta];
  if (!target) return;
  setCursor(indexAt(lay, target[0], target[1], p.col));
}
function movePage(delta: number) {
  const p = lay.pos[state.cursor];
  const np = Math.max(0, Math.min(lay.pages.length - 1, p.page + delta));
  if (np === p.page) return;
  setCursor(indexAt(lay, np, p.line, p.col));
}
function lineEdge(end: boolean) {
  const p = lay.pos[state.cursor];
  setCursor(indexAt(lay, p.page, p.line, end ? Number.MAX_SAFE_INTEGER : 0));
}

// ---------- 描画 ----------
/** 2列×3行のグリッドに並べる順。裏から見ると、左右の列が入れ替わる */
const dotsHtml = (order: number[]) => Array.from(
  { length: 64 },
  (_, v) => '<span class="dots" aria-hidden="true">' +
    order.map((n) => (v & (1 << (n - 1)) ? '<i class="on"></i>' : '<i></i>')).join('') + '</span>',
);
const DOTS_FRONT = dotsHtml([1, 4, 2, 5, 3, 6]);
const DOTS_BACK = dotsHtml([4, 1, 5, 2, 6, 3]);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function cellHtml(value: number | undefined, r: Reading | null): string {
  const DOTS_HTML = state.mirror ? DOTS_BACK : DOTS_FRONT;
  if (value === undefined) {
    return state.view === 'kana' ? '<span class="rd"></span>' : DOTS_HTML[0].replace('class="dots"', 'class="dots" style="visibility:hidden"') + (state.view === 'both' ? '<span class="rd"></span>' : '');
  }
  const rd = r ? `<span class="rd ${r.kind === 'sign' ? 'sign' : r.kind === 'unknown' ? 'unknown' : ''}">${esc(r.label)}</span>` : '<span class="rd"></span>';
  if (state.view === 'braille') return DOTS_HTML[value];
  if (state.view === 'kana') return rd;
  return DOTS_HTML[value] + rd;
}

/** 画面の幅に収まるよう、マス目の幅を 22〜30px で決める */
function fitCells() {
  const main = editor.parentElement!;
  // main の左右の余白 32、ページの余白 28、行番号 26、行末 22
  const avail = main.clientWidth - 32 - 28 - 26 - 22 - 4;
  const w = Math.max(22, Math.min(30, Math.floor(avail / state.setup.cellsPerLine)));
  editor.style.setProperty('--cell-w', `${w}px`);
}

// ---------- 画面キー ----------
/** 画面キーで選んでいる点（確定するまでのマス） */
let padDots = 0;
const padVisible = () => state.pad ?? COARSE;

function renderPad() {
  const show = padVisible();
  touchPad.hidden = !show;
  btnPad.setAttribute('aria-pressed', String(show));
  if (!show) return;
  // 裏から見る表示では、点のボタンも左右を入れ替える
  const order = state.mirror ? [4, 1, 5, 2, 6, 3] : [1, 4, 2, 5, 3, 6];
  padDotsEl.innerHTML = order.map((n) => {
    const on = (padDots & (1 << (n - 1))) !== 0;
    return `<button type="button" data-dot="${n}" class="${on ? 'on' : ''}" aria-pressed="${on}" aria-label="${n}の点">${n}</button>`;
  }).join('');
  padPreview.innerHTML = (state.mirror ? DOTS_BACK : DOTS_FRONT)[padDots];
  padInsert.textContent = state.insert ? '挿入' : '上書き';
}

// ボタンを押してもフォーカスを動かさない（キーボードの入力先と、タブレットの文字キーボードをそのままにする）
touchPad.addEventListener('mousedown', (e) => e.preventDefault());
touchPad.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!b) return;
  if (b.dataset.dot) {
    padDots ^= 1 << (Number(b.dataset.dot) - 1);
    renderPad();
    return;
  }
  if (b.dataset.act === 'commit') {
    if (!padDots) { announce('点が選ばれていません'); return; }
    const v = padDots;
    padDots = 0;
    insertTokens([v]);
    announce(`${describeCell(v)} ${readings[state.cursor - 1]?.label ?? ''}`);
    return;
  }
  if (b.dataset.act === 'space') {
    padDots = 0;
    insertTokens([0]);
    announce('マスあけ');
    return;
  }
  if (b.dataset.key) {
    const ctrl = b.dataset.ctrl === '1';
    handleCommonKey(new KeyboardEvent('keydown', { key: b.dataset.key, ctrlKey: ctrl, cancelable: true }));
    renderPad();
  }
});
btnPad.addEventListener('click', () => {
  state.pad = !padVisible();
  renderPad();
  scheduleSave();
});

function render() {
  fitCells();
  lay = layout(state.tokens, state.setup);
  readings = readTokens(state.tokens);
  const N = state.setup.cellsPerLine;
  const L = state.setup.linesPerPage;
  const cur = lay.pos[state.cursor];
  const page = lay.pages[cur.page];
  const slate = findSlate(state.setup.slateId);
  /** 小型点字器で、紙をずらす行の間隔（ずらさないときは 0） */
  const shift = slate && slate.windowLines < L ? slate.windowLines : 0;

  let h = `<div class="page view-${state.view}${state.mirror ? ' mirror' : ''}">`;
  h += `<div class="page-head"><span>${esc(state.title)}</span><span>ページ ${cur.page + 1} / ${lay.pages.length}</span></div>`;
  h += '<div class="ruler"><span class="corner"></span>';
  for (let c = 1; c <= N; c++) h += `<span class="${c % 5 === 0 ? 'tick' : ''}">${c}</span>`;
  h += '</div>';
  for (let l = 0; l < L; l++) {
    const ln = page[l];
    const shiftHere = shift > 0 && l > 0 && l % shift === 0;
    h += `<div class="row${l === 0 ? ' first' : ''}${shiftHere ? ' shift' : ''}"${shiftHere ? ' title="ここで点字器をずらす"' : ''}><span class="ln">${l + 1}</span>`;
    for (let c = 0; c < N; c++) {
      const k = ln?.cells[c];
      const isCur = cur.line === l && cur.col === c;
      h += `<div class="c${isCur ? ' cur' : ''}" data-l="${l}" data-c="${c}">` +
        cellHtml(k === undefined ? undefined : state.tokens[k], k === undefined ? null : readings[k]) + '</div>';
    }
    const mark = ln?.pb ? '⇟' : ln?.nl ? '↵' : '';
    const eolCur = cur.line === l && cur.col >= N;
    h += `<span class="eol${eolCur ? ' cur' : ''}" data-l="${l}" data-c="${N}" title="${ln?.pb ? '改ページ' : ln?.nl ? '改行' : ''}">${mark}</span></div>`;
  }
  h += '</div>';
  editor.innerHTML = h;

  const pageCount = lay.pages.length;
  statusEl.innerHTML =
    `<span>ページ <b>${cur.page + 1}</b> / ${pageCount}</span>` +
    `<span>行 <b>${cur.line + 1}</b></span>` +
    `<span>マス <b>${cur.col >= N ? '行末' : cur.col + 1}</b></span>` +
    `<span>${state.input === 'six' ? '6点入力' : 'かな入力'}</span>` +
    `<span>${state.insert ? '挿入' : '上書き'}</span>` +
    (state.mirror ? '<span>裏から（左右反転）</span>' : '') +
    `<span>${N}マス×${L}行${slate ? `・${esc(slate.name)}` : ''}</span>` +
    `<span class="version">ver ${APP_VERSION}</span>`;

  editor.querySelector('.cur')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  renderPad();
  scheduleSave();
}

function announce(text: string) {
  announceEl.textContent = '';
  // 同じ文言でも読み上げさせるため、次のフレームで入れる
  requestAnimationFrame(() => { announceEl.textContent = text; });
}
function announceCursor() {
  const p = lay.pos[state.cursor];
  const t = state.tokens[state.cursor];
  const what = t === undefined ? '文末' : t === NL ? '改行' : t === PB ? '改ページ' : `${describeCell(t)} ${readings[state.cursor]?.label ?? ''}`;
  announce(`${p.page + 1}ページ ${p.line + 1}行 ${p.col + 1}マス ${what}`);
}

function showMessage(text: string, kind: 'info' | 'error' = 'info') {
  messageEl.textContent = text;
  messageEl.className = `message${kind === 'error' ? ' error' : ''}`;
  messageEl.hidden = !text;
}

// ---------- 保存（ブラウザ内） ----------
let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        title: state.title, tokens: state.tokens, cursor: state.cursor, setup: state.setup,
        view: state.view, mirror: state.mirror, pad: state.pad, input: state.input, bseHeader: state.bseHeader,
      }));
    } catch { /* 容量超過などは無視 */ }
  }, 400);
}
function restore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const o = JSON.parse(raw);
    const doc = fromDocJson({ metadata: { title: o.title, ...o.setup, slate: o.setup?.slateId }, stream: o.tokens });
    state.tokens = doc.tokens;
    state.setup = doc.setup;
    state.title = doc.title;
    state.cursor = Math.min(Number(o.cursor) || 0, state.tokens.length);
    if (['braille', 'kana', 'both'].includes(o.view)) state.view = o.view;
    state.mirror = o.mirror === true;
    if (typeof o.pad === 'boolean') state.pad = o.pad;
    if (['six', 'kana'].includes(o.input)) state.input = o.input;
    state.bseHeader = o.bseHeader !== false;
  } catch { /* 壊れていれば初期状態 */ }
}

// ---------- ファイル ----------
function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const safeName = () => (state.title.trim() || DEFAULT_TITLE).replace(/[\\/:*?"<>|]/g, '_');

function saveBse() {
  download(`${safeName()}.bse`, exportBse(state.tokens, state.setup, { header: state.bseHeader }), 'application/octet-stream');
}
function saveBes() {
  const problem = besSetupProblem(state.setup);
  if (problem) return showMessage(problem, 'error');
  download(`${safeName()}.bes`, exportBes(state.tokens, state.setup), 'application/octet-stream');
}
function saveJson() {
  download(`${safeName()}.json`, JSON.stringify(toDocJson(state.tokens, state.setup, state.title), null, 1), 'application/json');
}

function loadDocument(tokens: Token[], setup: Setup | undefined, title: string) {
  pushUndo();
  state.tokens = tokens;
  state.cursor = 0;
  if (setup) state.setup = setup;
  state.title = title;
  syncControls();
  render();
}

async function openFile(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base = file.name.replace(/\.[^.]+$/, '');
  try {
    if (/\.json$/i.test(file.name)) {
      const doc = fromDocJson(JSON.parse(new TextDecoder().decode(bytes)));
      loadDocument(doc.tokens, doc.setup, doc.title);
      showMessage(`${file.name} を読み込みました`);
    } else {
      const r = importBse(bytes);
      loadDocument(r.tokens, r.setup, base);
      showMessage([`${file.name} を読み込みました${r.setup ? '' : '（ヘッダーがないため、ページ設定は今のままです）'}`, ...r.warnings].join(' / '));
    }
  } catch (e) {
    showMessage(`読み込めませんでした: ${(e as Error).message}`, 'error');
  }
}

async function importTextFile(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = decodeBytes(bytes); // Shift_JIS とみなす
  }
  const r = textToBraille(text);
  insertTokens(r.tokens);
  reportUnsupported(r.unsupported, `${file.name} を点訳して挿入しました`);
}

function reportUnsupported(chars: string[], okText = '') {
  if (chars.length) {
    showMessage(`変換できない文字を飛ばしました: ${chars.slice(0, 30).join(' ')}${chars.length > 30 ? ' …' : ''}（漢字・特殊音などは、かなに直すか6点入力で入れてください）`, 'error');
  } else {
    showMessage(okText);
  }
}

// ---------- キー操作 ----------
/** 両方の入力モードで共通のキー。処理したら true */
function handleCommonKey(e: KeyboardEvent): boolean {
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key;
  const run = (f: () => void) => { e.preventDefault(); f(); return true; };

  if (ctrl && !e.altKey) {
    if (key === 'z' || key === 'Z') return run(e.shiftKey ? redo : undo);
    if (key === 'y' || key === 'Y') return run(redo);
    if (key === 's' || key === 'S') return run(e.shiftKey ? saveBes : saveBse);
    if (key === 'o' || key === 'O') return run(() => fileOpen.click());
    if (key === 'Enter') return run(() => { insertTokens([PB]); announce('改ページ'); });
    if (key === 'Home') return run(() => setCursor(0));
    if (key === 'End') return run(() => setCursor(state.tokens.length));
    return false;
  }
  if (e.altKey) return false;
  switch (key) {
    case 'F1': return run(() => { window.open('./manual.html', '_blank', 'noopener'); });
    // 裏から見る表示では行が右から左へ進むので、見た目の向きに合わせて入れ替える
    case 'ArrowLeft': return run(() => setCursor(state.cursor + (state.mirror ? 1 : -1)));
    case 'ArrowRight': return run(() => setCursor(state.cursor + (state.mirror ? -1 : 1)));
    case 'ArrowUp': return run(() => moveVertical(-1));
    case 'ArrowDown': return run(() => moveVertical(1));
    case 'Home': return run(() => lineEdge(false));
    case 'End': return run(() => lineEdge(true));
    case 'PageUp': return run(() => movePage(-1));
    case 'PageDown': return run(() => movePage(1));
    case 'Backspace': return run(deleteBackward);
    case 'Delete': return run(deleteForward);
    case 'Enter': return run(() => { insertTokens([NL]); announce('改行'); });
    case 'Insert': return run(() => { state.insert = !state.insert; render(); announce(state.insert ? '挿入' : '上書き'); });
  }
  return false;
}

// 6点同時押し入力（パーキンス方式）
const CHORD_KEYS: Record<string, number> = { KeyF: 1, KeyD: 2, KeyS: 4, KeyJ: 8, KeyK: 16, KeyL: 32, Space: 0 };
const chordDown = new Set<string>();
let chordAcc = 0;
let chordActive = false;
function resetChord() { chordDown.clear(); chordAcc = 0; chordActive = false; }

editor.addEventListener('keydown', (e) => {
  if (state.input === 'six' && e.code in CHORD_KEYS && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    if (e.repeat) return;
    chordDown.add(e.code);
    chordAcc |= CHORD_KEYS[e.code];
    chordActive = true;
    return;
  }
  if (chordActive) { e.preventDefault(); return; } // 同時押しの途中は他のキーを無視
  if (handleCommonKey(e)) return;
  if (state.input === 'kana' && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    kanaInput.focus(); // 文字はかな入力欄に入る
  }
});
editor.addEventListener('keyup', (e) => {
  if (!chordActive || !(e.code in CHORD_KEYS)) return;
  e.preventDefault();
  chordDown.delete(e.code);
  if (chordDown.size === 0) {
    const v = chordAcc;
    resetChord();
    insertTokens([v]);
    announce(`${describeCell(v)} ${readings[state.cursor - 1]?.label ?? ''}`);
  }
});
editor.addEventListener('blur', resetChord);

editor.addEventListener('mousedown', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-l]');
  if (!el) return;
  e.preventDefault();
  editor.focus();
  const p = lay.pos[state.cursor];
  setCursor(indexAt(lay, p.page, Number(el.dataset.l), Number(el.dataset.c)));
});

// かな入力欄
function submitKana() {
  if (!kanaInput.value) return;
  const r = textToBraille(kanaInput.value);
  insertTokens(r.tokens);
  reportUnsupported(r.unsupported);
  if (!r.unsupported.length) kanaInput.value = '';
}
kanaInput.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return; // IME 変換中
  if (e.key === 'Escape') { e.preventDefault(); editor.focus(); return; }
  if (e.key === 'Enter' && kanaInput.value && !e.ctrlKey) {
    e.preventDefault();
    submitKana();
    return;
  }
  if (kanaInput.value === '') handleCommonKey(e);
});

// ---------- ツールバー ----------
/** ページ設定の選択肢に、点字器を種類ごとに加える（「自由設定…」の前） */
function buildSetupOptions() {
  const custom = selSetup.querySelector('option[value="custom"]')!;
  const groups = new Map<SlateGroup, HTMLOptGroupElement>();
  for (const s of SLATES) {
    let g = groups.get(s.group);
    if (!g) {
      g = document.createElement('optgroup');
      g.label = GROUP_LABEL[s.group];
      g.dataset.group = s.group;
      groups.set(s.group, g);
      custom.before(g);
    }
    g.append(new Option(slateLabel(s), `slate:${s.id}`));
  }
}

const printDialog = setupPrintDialog(
  () => ({ title: state.title, setup: state.setup, tokens: state.tokens, lay, readings }),
  () => editor.focus(),
  // 下書きを印刷したら、点字器で書くときの見え方（点字だけ、反転は印刷に合わせる）にする
  (mirror) => {
    state.view = 'braille';
    state.mirror = mirror;
    syncControls();
    render();
  },
);

function syncControls() {
  selInput.value = state.input;
  selView.value = state.view;
  chkMirror.checked = state.mirror;
  chkHeader.checked = state.bseHeader;
  inpTitle.value = state.title;
  const slate = findSlate(state.setup.slateId);
  let key: string;
  if (slate && slate.pageLines === state.setup.linesPerPage) {
    key = `slate:${slate.id}`;
  } else if (slate) {
    // 小型点字器で紙の行数だけ変えたもの
    key = `slate:${slate.id}:${state.setup.linesPerPage}`;
    if (!selSetup.querySelector(`option[value="${key}"]`)) {
      const o = new Option(`${slate.name}　${slate.cells}マス×${state.setup.linesPerPage}行`, key);
      selSetup.querySelector(`optgroup[data-group="${slate.group}"]`)?.append(o);
    }
  } else {
    key = `${state.setup.cellsPerLine}x${state.setup.linesPerPage}`;
    if (![...selSetup.options].some((o) => o.value === key)) {
      const o = new Option(`${state.setup.cellsPerLine}マス×${state.setup.linesPerPage}行`, key);
      selSetup.querySelector('optgroup[data-group="paper"]')!.append(o);
    }
  }
  selSetup.value = key;
  kanaBar.hidden = state.input !== 'kana';
}

$('btn-new').addEventListener('click', () => {
  if (state.tokens.length && !confirm('今の文書を閉じて新しく作りますか？（元に戻す で戻せます）')) return;
  loadDocument([], undefined, DEFAULT_TITLE);
  showMessage('');
  editor.focus();
});
$('btn-open').addEventListener('click', () => fileOpen.click());
$('btn-save-bse').addEventListener('click', saveBse);
$('btn-save-bes').addEventListener('click', saveBes);
$('btn-save-json').addEventListener('click', saveJson);
$('btn-import-text').addEventListener('click', () => fileText.click());
$('btn-print').addEventListener('click', () => printDialog.open());
$('btn-kana-go').addEventListener('click', () => { submitKana(); if (!COARSE) kanaInput.focus(); });
$('btn-kana-back').addEventListener('click', () => {
  // タブレットでは文字キーボードを閉じるだけにする（点字の欄にフォーカスしてもキーボードは出ない）
  kanaInput.blur();
  if (!COARSE) editor.focus();
});
window.addEventListener('resize', () => fitCells());
fileOpen.addEventListener('change', async () => {
  const f = fileOpen.files?.[0];
  fileOpen.value = '';
  if (f) await openFile(f);
  editor.focus();
});
fileText.addEventListener('change', async () => {
  const f = fileText.files?.[0];
  fileText.value = '';
  if (f) await importTextFile(f);
  editor.focus();
});

selInput.addEventListener('change', () => {
  state.input = selInput.value as InputMode;
  syncControls();
  render();
  (state.input === 'kana' ? kanaInput : editor).focus();
});
selView.addEventListener('change', () => {
  state.view = selView.value as ViewMode;
  render();
  editor.focus();
});
chkMirror.addEventListener('change', () => {
  state.mirror = chkMirror.checked;
  render();
  announce(state.mirror ? '裏から見る表示（左右反転）' : '表から見る表示');
  editor.focus();
});
selSetup.addEventListener('change', () => {
  if (selSetup.value === 'custom') {
    const ans = prompt('1行のマス数と1ページの行数を入力してください（例: 32 18）', `${state.setup.cellsPerLine} ${state.setup.linesPerPage}`);
    const m = ans?.match(/^\s*(\d+)\s*[x×*,\s]\s*(\d+)\s*$/i);
    const n = m ? Number(m[1]) : 0;
    const l = m ? Number(m[2]) : 0;
    if (n >= 1 && n <= 100 && l >= 1 && l <= 100) {
      // マス数が今の点字器と同じなら、紙の行数を変えただけとみなして点字器を残す
      const slate = findSlate(state.setup.slateId);
      state.setup = { cellsPerLine: n, linesPerPage: l, ...(slate?.cells === n ? { slateId: slate.id } : {}) };
    } else if (ans != null) showMessage('マス数・行数は 1〜100 の数で入力してください', 'error');
  } else if (selSetup.value.startsWith('slate:')) {
    const [, id, lines] = selSetup.value.split(':');
    const slate = findSlate(id)!;
    state.setup = { cellsPerLine: slate.cells, linesPerPage: lines ? Number(lines) : slate.pageLines, slateId: slate.id };
  } else {
    const [n, l] = selSetup.value.split('x').map(Number);
    state.setup = { cellsPerLine: n, linesPerPage: l };
  }
  syncControls();
  render();
  editor.focus();
});
chkHeader.addEventListener('change', () => { state.bseHeader = chkHeader.checked; scheduleSave(); });
inpTitle.addEventListener('input', () => { state.title = inpTitle.value; render(); });

window.addEventListener('blur', resetChord);
// Ctrl+P は、どこにフォーカスがあってもブラウザの印刷ではなく下書きの印刷を開く
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'p' || e.key === 'P')) {
    e.preventDefault();
    e.stopPropagation();
    if (!($('dlg-print') as HTMLDialogElement).open) printDialog.open();
  }
}, true);

// ---------- 起動 ----------
buildSetupOptions();
restore();
syncControls();
render();
(state.input === 'kana' ? kanaInput : editor).focus();
