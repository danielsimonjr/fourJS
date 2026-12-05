import { bidiClassOf } from "../bidi-class-lookup.js";

export const TYPES = {
  L: 1 << 0,
  R: 1 << 1,
  EN: 1 << 2,
  ES: 1 << 3,
  ET: 1 << 4,
  AN: 1 << 5,
  CS: 1 << 6,
  B: 1 << 7,
  S: 1 << 8,
  WS: 1 << 9,
  ON: 1 << 10,
  BN: 1 << 11,
  NSM: 1 << 12,
  AL: 1 << 13,
  LRO: 1 << 14,
  RLO: 1 << 15,
  LRE: 1 << 16,
  RLE: 1 << 17,
  PDF: 1 << 18,
  LRI: 1 << 19,
  RLI: 1 << 20,
  FSI: 1 << 21,
  PDI: 1 << 22,
} as const;

const NAME_TO_TYPE: Record<string, number> = {
  L: TYPES.L,
  R: TYPES.R,
  EN: TYPES.EN,
  ES: TYPES.ES,
  ET: TYPES.ET,
  AN: TYPES.AN,
  CS: TYPES.CS,
  B: TYPES.B,
  S: TYPES.S,
  WS: TYPES.WS,
  ON: TYPES.ON,
  BN: TYPES.BN,
  NSM: TYPES.NSM,
  AL: TYPES.AL,
  LRO: TYPES.LRO,
  RLO: TYPES.RLO,
  LRE: TYPES.LRE,
  RLE: TYPES.RLE,
  PDF: TYPES.PDF,
  LRI: TYPES.LRI,
  RLI: TYPES.RLI,
  FSI: TYPES.FSI,
  PDI: TYPES.PDI,
};

export const ISOLATE_INIT_TYPES = TYPES.LRI | TYPES.RLI | TYPES.FSI;
export const STRONG_TYPES = TYPES.L | TYPES.R | TYPES.AL;
export const NEUTRAL_ISOLATE_TYPES =
  TYPES.B |
  TYPES.S |
  TYPES.WS |
  TYPES.ON |
  TYPES.FSI |
  TYPES.LRI |
  TYPES.RLI |
  TYPES.PDI;
export const BN_LIKE_TYPES =
  TYPES.BN | TYPES.RLE | TYPES.LRE | TYPES.RLO | TYPES.LRO | TYPES.PDF;
export const TRAILING_TYPES =
  TYPES.S | TYPES.WS | TYPES.B | ISOLATE_INIT_TYPES | TYPES.PDI | BN_LIKE_TYPES;

/** Bidirectional class of one UTF-16 code unit as a UAX #9 type bitmask. */
export function getBidiCharType(char: string): number {
  const cp = char.codePointAt(0) ?? 0;
  const name = bidiClassOf(cp);
  return NAME_TO_TYPE[name] ?? TYPES.L;
}

/** Original UCD class name (for NSM-after-bracket checks in N0). */
export function getOriginalBidiCharType(char: string): number {
  return getBidiCharType(char);
}
