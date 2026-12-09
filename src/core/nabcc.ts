import type { Cell } from './cell';

/** 仕様書 4.3 の NABCC 64文字変換テーブル（インデックス = マスの値） */
export const NABCC_TABLE =
  ' A1B\'K2L@CIF/MSP' + // 00-15
  '"E3H9O6R^DJG>NTQ' + // 16-31
  ',*5<-U8V.%[$+X!&' + // 32-47
  ';:4\\0Z7(_?W]#Y)='; // 48-63

if (NABCC_TABLE.length !== 64) throw new Error('NABCC table must have 64 entries');

const DECODE = new Map<string, Cell>();
for (let i = 0; i < 64; i++) DECODE.set(NABCC_TABLE[i], i);

export function cellToNabcc(c: Cell): string {
  return NABCC_TABLE[c & 0x3f];
}

/**
 * NABCC 文字をマスの値に戻す。見つからなければ -1。
 * 小文字 a-z と ` { | } ~ は、ASCII で 0x20 引いた大文字側と同じマスとして読む（一般的な慣例）。
 */
export function nabccToCell(ch: string): Cell | -1 {
  let code = ch.charCodeAt(0);
  if (code >= 0x60 && code <= 0x7e) code -= 0x20;
  return DECODE.get(String.fromCharCode(code)) ?? -1;
}
