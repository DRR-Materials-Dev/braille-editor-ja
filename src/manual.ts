/**
 * マニュアルの図と早見表。変換に使っている表から作るので、アプリの動きと食い違わない。
 */
import './manual.css';
import { APP_VERSION } from './version';
import { dotNumbers, SIGN, type Cell } from './core/cell';
import { DIGITS, LETTERS, PUNCT, textToBraille } from './core/kana';

const KEY_OF_DOT = ['', 'F', 'D', 'S', 'J', 'K', 'L'];
const DOT_ORDER = [1, 4, 2, 5, 3, 6];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function dotsSvg(c: Cell): string {
  return '<span class="dots" aria-hidden="true">' +
    DOT_ORDER.map((n) => (c & (1 << (n - 1)) ? '<i class="on"></i>' : '<i></i>')).join('') + '</span>';
}
function dotText(c: Cell): string {
  return c === 0 ? 'マスあけ' : dotNumbers(c).join('') ;
}
function keyText(c: Cell): string {
  return c === 0 ? 'Space' : dotNumbers(c).map((n) => KEY_OF_DOT[n]).join('+');
}

/** 1項目: 見出しと、1マス以上の点字 */
function item(label: string, cells: Cell[]): string {
  const desc = cells.map((c) => `${dotText(c)}の点（${keyText(c)}）`).join('、');
  return `<div class="item" role="listitem" aria-label="${esc(label)}: ${esc(desc)}">` +
    `<div class="item-label">${esc(label)}</div>` +
    `<div class="item-cells">${cells.map(dotsSvg).join('')}</div>` +
    `<div class="item-dots" aria-hidden="true">${cells.map(dotText).join(' / ')}</div>` +
    `<div class="item-keys" aria-hidden="true">${cells.map(keyText).join(' / ')}</div>` +
    '</div>';
}

function group(title: string, note: string, items: string[]): string {
  return `<h3>${esc(title)}</h3>${note ? `<p class="note">${note}</p>` : ''}<div class="items" role="list">${items.join('')}</div>`;
}

const kana = (chars: string) =>
  Array.from(chars).map((ch) => item(ch, textToBraille(ch).tokens));
const kanaPairs = (list: string[]) => list.map((s) => item(s, textToBraille(s).tokens));

function renderCharts() {
  const el = document.getElementById('charts');
  if (!el) return;
  const signs: [string, Cell][] = [
    ['数符', SIGN.NUMBER], ['外字符', SIGN.FOREIGN], ['大文字符', SIGN.CAPITAL],
    ['濁音符', SIGN.DAKUTEN], ['半濁音符', SIGN.HANDAKUTEN], ['拗音符', SIGN.YOON],
    ['拗濁音符', SIGN.YOON_DAKU], ['拗半濁音符', SIGN.YOON_HANDAKU], ['つなぎ符', SIGN.TSUNAGI],
  ];
  el.innerHTML = [
    group('清音・撥音・促音・長音', '', kana('アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヰヱヲンッー')),
    group('濁音・半濁音', '濁音符（5の点）または半濁音符（6の点）の後に、清音を書きます。', kana('ガギグゲゴザジズゼゾダヂヅデドバビブベボヴパピプペポ')),
    group('拗音・拗濁音・拗半濁音', '拗音符などの後に、同じ行のア段・ウ段・オ段を書きます。', kanaPairs([
      'キャ', 'キュ', 'キョ', 'シャ', 'シュ', 'ショ', 'チャ', 'チュ', 'チョ', 'ニャ', 'ニュ', 'ニョ',
      'ヒャ', 'ヒュ', 'ヒョ', 'ミャ', 'ミュ', 'ミョ', 'リャ', 'リュ', 'リョ',
      'ギャ', 'ギュ', 'ギョ', 'ジャ', 'ジュ', 'ジョ', 'ヂャ', 'ヂュ', 'ヂョ', 'ビャ', 'ビュ', 'ビョ', 'ピャ', 'ピュ', 'ピョ',
    ])),
    group('符号', 'かな入力では自動で入ります。6点入力では自分で入れます。', signs.map(([n, c]) => item(n, [c]))),
    group('数字', '数符の後に書きます。例：12 は 数符・1・2。', [...DIGITS].map(([k, c]) => item(k, [c]))),
    group('アルファベット', '外字符の後に書きます。大文字は前に大文字符を付けます。', [...LETTERS].map(([k, c]) => item(k, [c]))),
    group('記号', '読点の後は1マス、句点の後は2マスあけます。', [...PUNCT].map(([k, c]) => item(k === '?' ? '？' : k === '!' ? '！' : k, [c]))),
  ].join('');
}

function renderKeymap() {
  const el = document.getElementById('keymap');
  if (!el) return;
  const key = (k: string, dot: string, cls = '') =>
    `<div class="key ${cls}"><kbd>${k}</kbd><span>${dot}</span></div>`;
  el.innerHTML =
    '<div class="hand">' + key('S', '3の点') + key('D', '2の点') + key('F', '1の点') + '</div>' +
    '<div class="hand">' + key('J', '4の点') + key('K', '5の点') + key('L', '6の点') + '</div>' +
    '<div class="space">' + key('Space', 'マスあけ', 'wide') + '</div>' +
    '<div class="cell-guide"><span class="dots big" aria-hidden="true">' +
    DOT_ORDER.map((n) => `<i class="on"><b>${n}</b></i>`).join('') +
    '</span><span>点の番号（左の列が上から1・2・3、右の列が上から4・5・6）</span></div>';
}

async function renderSample() {
  const el = document.getElementById('sample-text');
  if (!el) return;
  try {
    const res = await fetch('./samples/sample-kana.txt');
    el.textContent = res.ok ? await res.text() : '（サンプルを読み込めませんでした）';
  } catch {
    el.textContent = '（サンプルを読み込めませんでした）';
  }
}

const versionEl = document.getElementById('app-version');
if (versionEl) versionEl.textContent = `ver ${APP_VERSION}`;
renderKeymap();
renderCharts();
void renderSample();
