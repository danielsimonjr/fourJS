// Adapted from hdrify packages/hdrify/src/jxl/jxlEntropy.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT
/**
 * JPEG XL Annex C.2.4 prefix decoding (Brotli RFC 7932 sections 3.4–3.5).
 */
import type { JxlBitReader } from "./jxl-bit-reader.js";

const PREFIX_MAX_BITS = 15;

/** Single-level lookup table indexed by the next `bits` stream bits (LSB-first). */
export interface PrefixCode {
  bits: number;
  symbols: Uint16Array;
  lengths: Uint8Array;
}

/**
 * Build a canonical prefix-code table from per-symbol code lengths. A single used symbol yields a
 * 0-bit code; otherwise the lengths must form a complete code.
 * At most 32,768 entries occupy 96 KiB per decoded table.
 */
function buildPrefixCode(codeLengths: Uint8Array): PrefixCode {
  // The caller has verified a complete tree or a single used symbol.
  let maxLen = 0;
  let used = 0;
  let last = 0;
  const blCount = new Uint32Array(PREFIX_MAX_BITS + 1);
  for (let s = 0; s < codeLengths.length; s++) {
    const l = codeLengths[s];
    if (l === 0) continue;
    used++;
    last = s;
    blCount[l]++;
    if (l > maxLen) maxLen = l;
  }
  if (used === 1)
    return {
      bits: 0,
      symbols: Uint16Array.of(last),
      lengths: Uint8Array.of(0),
    };

  const nextCode = new Uint32Array(PREFIX_MAX_BITS + 2);
  for (let l = 1, code = 0; l <= maxLen; l++) {
    code = (code + blCount[l - 1]) << 1;
    nextCode[l] = code;
  }

  const size = 1 << maxLen;
  const symbols = new Uint16Array(size);
  const lengths = new Uint8Array(size);
  for (let s = 0; s < codeLengths.length; s++) {
    const l = codeLengths[s];
    if (l === 0) continue;
    const code = nextCode[l]++;
    let rev = 0;
    for (let b = 0; b < l; b++) rev |= ((code >> b) & 1) << (l - 1 - b);
    for (let j = rev; j < size; j += 1 << l) {
      symbols[j] = s;
      lengths[j] = l;
    }
  }
  return { bits: maxLen, symbols, lengths };
}

const CODE_LENGTH_CODE_ORDER = [
  1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15,
];
/** Static code for code-length code lengths as [bits, value] by 4 peeked bits. */
const CODE_LENGTH_HUFF = [
  2, 0, 2, 4, 2, 3, 3, 2, 2, 0, 2, 4, 2, 3, 4, 1, 2, 0, 2, 4, 2, 3, 3, 2, 2, 0,
  2, 4, 2, 3, 4, 5,
];

/** Read a prefix code for `alphabetSize` symbols (libjxl HuffmanDecodingData::ReadFromBitStream). */
export function readPrefixCode(
  br: JxlBitReader,
  alphabetSize: number,
): PrefixCode {
  if (alphabetSize === 1)
    return { bits: 0, symbols: Uint16Array.of(0), lengths: Uint8Array.of(0) };
  if (
    !Number.isInteger(alphabetSize) ||
    alphabetSize < 1 ||
    alphabetSize > 1 << PREFIX_MAX_BITS
  )
    throw new RangeError("JXL: invalid prefix alphabet size");
  const lengths = new Uint8Array(alphabetSize);
  const hskip = br.readBits(2);

  if (hskip === 1) {
    // Simple code (ReadSimpleCode).
    const maxBits = 32 - Math.clz32(alphabetSize - 1);
    let n = br.readBits(2) + 1;
    const syms: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = br.readBits(maxBits);
      if (s >= alphabetSize || syms.includes(s))
        throw new Error("JXL: invalid simple prefix code");
      syms.push(s);
    }

    if (n === 1)
      return {
        bits: 0,
        symbols: Uint16Array.of(syms[0]),
        lengths: Uint8Array.of(0),
      };
    if (n === 4) {
      n += br.readBits(1);
    }
    const lens = [[], [1, 1], [1, 2, 2], [2, 2, 2, 2], [1, 2, 3, 3]][n - 1];
    for (let i = 0; i < syms.length; i++) lengths[syms[i]] = lens[i];
    return buildPrefixCode(lengths);
  }

  // Complex code: code-length code lengths, then code lengths with repeat codes 16/17.
  const lengthCodeLengths = new Uint8Array(18);
  let space = 32;
  let numCodes = 0;
  for (let i = hskip; i < 18 && space > 0; i++) {
    const p = br.peekBits(4) * 2;
    br.skipBits(CODE_LENGTH_HUFF[p]);
    const v = CODE_LENGTH_HUFF[p + 1];
    lengthCodeLengths[CODE_LENGTH_CODE_ORDER[i]] = v;
    if (v !== 0) {
      space -= 32 >> v;
      numCodes++;
    }
  }
  if (numCodes !== 1 && space !== 0)
    throw new Error("JXL: invalid prefix code-length code");
  const lengthCode = buildPrefixCode(lengthCodeLengths);

  let symbol = 0;
  let prevLen = 8;
  let repeat = 0;
  let repeatLen = 0;
  space = 1 << PREFIX_MAX_BITS;
  while (symbol < alphabetSize && space > 0) {
    const len = readPrefixSymbol(br, lengthCode);
    if (len < 16) {
      repeat = 0;
      lengths[symbol++] = len;
      if (len !== 0) {
        prevLen = len;
        space -= (1 << PREFIX_MAX_BITS) >> len;
      }
    } else {
      const extraBits = len - 14;
      const newLen = len === 16 ? prevLen : 0;
      if (repeatLen !== newLen) {
        repeat = 0;
        repeatLen = newLen;
      }
      const oldRepeat = repeat;
      if (repeat > 0) repeat = (repeat - 2) << extraBits;
      repeat += br.readBits(extraBits) + 3;
      const delta = repeat - oldRepeat;
      if (symbol + delta > alphabetSize)
        throw new Error("JXL: prefix code repeat overflow");
      lengths.fill(repeatLen, symbol, symbol + delta);
      symbol += delta;
      if (repeatLen !== 0) space -= delta << (PREFIX_MAX_BITS - repeatLen);
    }
  }

  if (space !== 0) throw new Error("JXL: invalid prefix code lengths");
  return buildPrefixCode(lengths);
}

/** Lookahead may cross the section boundary but the selected code may not. */
export function readPrefixSymbol(br: JxlBitReader, code: PrefixCode): number {
  const index = br.peekBits(code.bits);
  br.skipBits(code.lengths[index]);

  return code.symbols[index];
}
