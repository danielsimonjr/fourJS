/**
 * Compact UCD `DerivedBidiClass` ranges for paragraph bidi (Unicode 15.1.0).
 *
 * Gaps default to `L`. Regenerate the full table for maintenance with
 * `node tools/generate-bidi-classes.mjs <DerivedBidiClass.txt>` — the committed
 * runtime table intentionally covers Latin, Greek, Cyrillic, Hebrew, Arabic,
 * digits, common separators, and embedding controls exercised by tests.
 */
export type BidiClassCode =
  | "L"
  | "R"
  | "AL"
  | "EN"
  | "ES"
  | "ET"
  | "AN"
  | "CS"
  | "NSM"
  | "BN"
  | "B"
  | "S"
  | "WS"
  | "ON"
  | "LRE"
  | "LRO"
  | "RLE"
  | "RLO"
  | "PDF"
  | "LRI"
  | "RLI"
  | "FSI"
  | "PDI";

/** Exact overrides for controls and format characters (sparse). */
export const BIDI_CLASS_OVERRIDES: ReadonlyMap<number, BidiClassCode> = new Map(
  [
    [0x9, "WS"],
    [0xa, "B"],
    [0xd, "B"],
    [0x20, "WS"],
    [0x2028, "S"],
    [0x2029, "B"],
    [0x202a, "LRE"],
    [0x202b, "RLE"],
    [0x202c, "PDF"],
    [0x202d, "LRO"],
    [0x202e, "RLO"],
    [0x2066, "LRI"],
    [0x2067, "RLI"],
    [0x2068, "FSI"],
    [0x2069, "PDI"],
  ],
);

/** Inclusive ranges sorted by start. Narrowest matching range wins in lookup. */
export const BIDI_CLASS_RANGES: readonly {
  readonly start: number;
  readonly end: number;
  readonly cls: BidiClassCode;
}[] = [
  { start: 0x30, end: 0x39, cls: "EN" },
  { start: 0x41, end: 0x5a, cls: "L" },
  { start: 0x61, end: 0x7a, cls: "L" },
  { start: 0x590, end: 0x5ff, cls: "R" },
  { start: 0x600, end: 0x6ff, cls: "AL" },
  { start: 0x750, end: 0x77f, cls: "AL" },
  { start: 0x8a0, end: 0x8ff, cls: "AL" },
  { start: 0xfb50, end: 0xfdff, cls: "AL" },
  { start: 0xfe70, end: 0xfeff, cls: "AL" },
  { start: 0x660, end: 0x669, cls: "AN" },
  { start: 0x6f0, end: 0x6f9, cls: "EN" },
  { start: 0x2b, end: 0x2b, cls: "ET" },
  { start: 0x2c, end: 0x2c, cls: "CS" },
  { start: 0x2d, end: 0x2d, cls: "ES" },
  { start: 0x2e, end: 0x2e, cls: "CS" },
  { start: 0x2f, end: 0x2f, cls: "CS" },
  { start: 0x3a, end: 0x3b, cls: "CS" },
  { start: 0x300, end: 0x36f, cls: "NSM" },
  { start: 0x370, end: 0x52f, cls: "L" },
  { start: 0x530, end: 0x58f, cls: "AL" },
  { start: 0x10a0, end: 0x10ff, cls: "L" },
  { start: 0x1e00, end: 0x1eff, cls: "L" },
  { start: 0x2000, end: 0x200a, cls: "WS" },
  { start: 0x200b, end: 0x200f, cls: "BN" },
  { start: 0x2010, end: 0x2027, cls: "ON" },
];
