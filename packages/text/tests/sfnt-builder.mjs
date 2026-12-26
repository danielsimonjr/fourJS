// Builds small fonts for tests, one table at a time. Every value is chosen by
// the test, so a font can use rare features or break the format on purpose.

const u8 = (value) => [value & 255];
const u16 = (value) => [(value >> 8) & 255, value & 255];
const u32 = (value) => [...u16(value >>> 16), ...u16(value)];
/** Words of 16 bits. */
export const words = (...values) => values.flatMap(u16);
/** Words of 32 bits. */
export const longs = (...values) => values.flatMap(u32);
const chars = (text) => [...text].map((char) => char.charCodeAt(0));

export const SFNT_TRUETYPE = 0x00010000;
export const SFNT_CFF = 0x4f54544f;

/** Joins tables into a font file. `tables` maps each tag to its bytes. */
export function sfnt(version, tables) {
  const entries = Object.entries(tables).filter(([, bytes]) => bytes);
  const header = [...u32(version), ...words(entries.length, 0, 0, 0)];
  let offset = 12 + entries.length * 16;
  const body = [];
  for (const [tag, bytes] of entries) {
    header.push(...chars(tag), ...longs(0, offset, bytes.length));
    const padded = [...bytes, ...Array((4 - (bytes.length % 4)) % 4).fill(0)];
    body.push(padded);
    offset += padded.length;
  }
  return Uint8Array.from([header, ...body].flat());
}

/**
 * The tables both outline formats share. Glyph `i` has the advance `advances[i]`.
 * @param {{glyphCount:number, advances?:number[], unitsPerEm?:number, cmap:number[]}} options
 */
function commonTables({ glyphCount, advances, unitsPerEm = 1000, cmap }) {
  const widths = advances ?? Array.from({ length: glyphCount }, () => 500);
  return {
    head: [
      ...longs(0x10000, 0x10000, 0, 0x5f0f3cf5),
      ...words(0, unitsPerEm),
      ...longs(0, 0, 0, 0),
      ...words(-10, -200, 900, 800, 0, 8, 2, 1, 0),
    ],
    hhea: [
      ...u32(0x10000),
      ...words(800, -200, 0, 1000, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0),
      ...u16(widths.length),
    ],
    maxp: [...u32(0x5000), ...u16(glyphCount)],
    hmtx: widths.flatMap((width) => words(width, 0)),
    cmap,
    name: words(0, 0, 6),
    post: [...longs(0x30000, 0), ...words(-100, 50), ...longs(0, 0, 0, 0, 0)],
  };
}

/** A `cmap` table. Each record is `[platform, encoding, subtable bytes]`. */
export function cmapTable(...records) {
  let offset = 4 + records.length * 8;
  const directory = words(0, records.length);
  for (const [platform, encoding, bytes] of records) {
    directory.push(...words(platform, encoding), ...u32(offset));
    offset += bytes.length;
  }
  return [...directory, ...records.flatMap(([, , bytes]) => bytes)];
}

/** Format 0: `glyphs` maps byte codes to glyphs. `language` is a Macintosh code plus one. */
export function cmapFormat0(glyphs, language = 0) {
  const bytes = Array.from({ length: 256 }, (_, code) => glyphs[code] ?? 0);
  return [...words(0, 262, language), ...bytes];
}

/**
 * Format 4. Each segment is `[first, last, delta]`, or `[first, last, delta,
 * glyphs]` to list its glyphs. The end marker is added unless `terminate` is
 * false.
 */
export function cmapFormat4(segments, { terminate = true, language = 0 } = {}) {
  const all = terminate ? [...segments, [0xffff, 0xffff, 1]] : segments;
  const listed = [];
  const rangeOffsets = all.map(([, , , glyphs], index) => {
    if (!glyphs) return 0;
    const offset = (all.length - index + listed.length) * 2;
    listed.push(...glyphs);
    return offset;
  });
  const body = words(
    all.length * 2,
    0,
    0,
    0,
    ...all.map(([, last]) => last),
    0,
    ...all.map(([first]) => first),
    ...all.map(([, , delta]) => delta),
    ...rangeOffsets,
    ...listed,
  );
  return [...words(4, body.length + 6, language), ...body];
}

/** Format 12 or 13. Each group is `[first, last, glyph]`. */
export function cmapGroups(format, groups) {
  return [
    ...words(format, 0),
    ...longs(16 + groups.length * 12, 0, groups.length, ...groups.flat()),
  ];
}

/** A `cmap` that maps `A`, `B`, `C` and so on to glyphs 1, 2, 3 and so on. */
export const lettersCmap = (glyphCount) =>
  cmapTable([3, 1, cmapFormat4([[65, 63 + glyphCount, -64]])]);

/** A simple `glyf` record. Each contour is a list of `[x, y, onCurve]`. */
export function simpleGlyph(...contours) {
  const points = contours.flat();
  const ends = [];
  let count = 0;
  for (const contour of contours) ends.push((count += contour.length) - 1);
  const deltas = (axis) =>
    points.flatMap((point, index) =>
      u16(point[axis] - (points[index - 1]?.[axis] ?? 0)),
    );
  return [
    ...words(contours.length, 0, 0, 0, 0, ...ends, 0),
    ...points.map((point) => (point[2] ? 1 : 0)),
    ...deltas(0),
    ...deltas(1),
  ];
}

/** A composite `glyf` record. Each component is `[flags, glyph, bytes]`, without the MORE flag. */
export function compositeGlyph(...components) {
  return [
    ...words(-1, 0, 0, 0, 0),
    ...components.flatMap(([flags, glyph, bytes], index) => [
      ...words(index < components.length - 1 ? flags | 32 : flags, glyph),
      ...bytes,
    ]),
  ];
}

/** A TrueType font. `glyphs` are `glyf` records. Glyph 0 is empty when it is `[]`. */
export function trueTypeFont({ glyphs, tables = {}, ...options }) {
  const glyphCount = glyphs.length;
  const offsets = [0];
  for (const glyph of glyphs) offsets.push(offsets.at(-1) + glyph.length);
  return sfnt(SFNT_TRUETYPE, {
    ...commonTables({ cmap: lettersCmap(glyphCount), ...options, glyphCount }),
    loca: longs(...offsets),
    glyf: glyphs.flat(),
    ...tables,
  });
}

/** A CFF INDEX with 16-bit offsets, or 32-bit counts for `version` 2. */
export function cffIndex(items, version = 1) {
  const count = version === 1 ? u16(items.length) : u32(items.length);
  if (items.length === 0) return count;
  const offsets = [1];
  for (const item of items) offsets.push(offsets.at(-1) + item.length);
  return [...count, 2, ...offsets.flatMap(u16), ...items.flat()];
}

/** A DICT. Entries are `[operator, ...operands]`. A string operand is a real number. */
export function cffDict(...entries) {
  const nibbles = "0123456789.E?-";
  const operand = (value) => {
    if (typeof value === "number") return [29, ...u32(value)];
    let digits = [...value].map((char) =>
      char === "-" ? 14 : nibbles.indexOf(char),
    );
    digits = [...digits, 15, ...(digits.length % 2 ? [] : [15])];
    const bytes = [30];
    for (let at = 0; at < digits.length; at += 2) {
      bytes.push((digits[at] << 4) | digits[at + 1]);
    }
    return bytes;
  };
  return entries.flatMap(([operator, ...operands]) => [
    ...operands.flatMap(operand),
    ...(operator >= 0x0c00 ? [12, operator & 255] : [operator]),
  ]);
}

/**
 * A Type 2 charstring. Numbers are operands and strings are operators, for
 * example `cs(100, 0, "rmoveto", 50, "hlineto", "endchar")`. An array adds raw
 * bytes, such as a hint mask.
 */
export function cs(...items) {
  const operators = {
    hstem: 1,
    vstem: 3,
    vmoveto: 4,
    rlineto: 5,
    hlineto: 6,
    vlineto: 7,
    rrcurveto: 8,
    callsubr: 10,
    return: 11,
    endchar: 14,
    vsindex: 15,
    blend: 16,
    hstemhm: 18,
    hintmask: 19,
    cntrmask: 20,
    rmoveto: 21,
    hmoveto: 22,
    vstemhm: 23,
    rcurveline: 24,
    rlinecurve: 25,
    vvcurveto: 26,
    hhcurveto: 27,
    callgsubr: 29,
    vhcurveto: 30,
    hvcurveto: 31,
  };
  const escaped = { dotsection: 0, hflex: 34, flex: 35, hflex1: 36, flex1: 37 };
  return items.flatMap((item) => {
    if (Array.isArray(item)) return item;
    if (typeof item === "string") {
      return item in escaped ? [12, escaped[item]] : [operators[item]];
    }
    if (!Number.isInteger(item)) return [255, ...u32(Math.round(item * 65536))];
    if (item >= -107 && item <= 107) return u8(item + 139);
    if (item >= 108 && item <= 1131) {
      return [247 + ((item - 108) >> 8), (item - 108) & 255];
    }
    if (item >= -1131 && item <= -108) {
      return [251 + ((-item - 108) >> 8), (-item - 108) & 255];
    }
    return [28, ...u16(item)];
  });
}

/** Lays out blocks whose DICTs hold the offsets of other blocks. */
function layout(build) {
  // Operands have a fixed size, so the second pass sees the final offsets.
  let offsets = {};
  let bytes = [];
  for (let pass = 0; pass < 2; pass += 1) {
    const next = {};
    bytes = [];
    for (const [name, block] of build(offsets)) {
      next[name] = bytes.length;
      bytes.push(...block);
    }
    offsets = next;
  }
  return bytes;
}

/**
 * An OpenType font with a `CFF ` table.
 *
 * `charset` holds raw charset bytes. `top` adds top DICT entries. `cid` makes a
 * CID-keyed font from `{ dicts, select }`: each dict has its own `subrs` and
 * `entries`, and `select` holds raw FDSelect bytes.
 */
export function cffFont({
  charstrings,
  globalSubrs = [],
  subrs = [],
  charset,
  top = [],
  cid,
  tables = {},
  ...options
}) {
  const privates = cid ? cid.dicts : [{ subrs }];
  const cff = layout((at) => {
    const offset = (name) => at[name] ?? 0;
    const privateDict = (index) =>
      cffDict([19, offset(`subrs${index}`) - offset(`private${index}`)]);
    const privateEntry = (index) => [
      18,
      privateDict(index).length,
      offset(`private${index}`),
    ];
    const dict = cffDict(
      ...(cid ? [[0x0c1e, 391, 392, 0]] : []),
      ...top,
      ...(charset ? [[15, offset("charset")]] : []),
      [17, offset("charstrings")],
      ...(cid
        ? [
            [0x0c24, offset("dicts")],
            [0x0c25, offset("select")],
          ]
        : [privateEntry(0)]),
    );
    return [
      ["header", [1, 0, 4, 2]],
      ["names", cffIndex([chars("Test")])],
      ["top", cffIndex([dict])],
      ["strings", cffIndex(cid ? [chars("Adobe"), chars("Identity")] : [])],
      ["globalSubrs", cffIndex(globalSubrs)],
      ["charset", charset ?? []],
      ["charstrings", cffIndex(charstrings)],
      ...privates.flatMap((entry, index) => [
        [`private${index}`, privateDict(index)],
        [`subrs${index}`, cffIndex(entry.subrs ?? [])],
      ]),
      ...(cid
        ? [
            [
              "dicts",
              cffIndex(
                cid.dicts.map((entry, index) =>
                  cffDict(...(entry.entries ?? []), privateEntry(index)),
                ),
              ),
            ],
            ["select", cid.select],
          ]
        : []),
    ];
  });
  const glyphCount = charstrings.length;
  return sfnt(SFNT_CFF, {
    ...commonTables({ cmap: lettersCmap(glyphCount), ...options, glyphCount }),
    "CFF ": cff,
    ...tables,
  });
}

/**
 * An OpenType font with a `CFF2` table. `regionCounts` gives the number of
 * variation regions of each item variation data. `sharedPrivateBytes` makes
 * every font DICT use one private DICT of that many bytes.
 */
export function cff2Font({
  charstrings,
  globalSubrs = [],
  dicts = [{}],
  select,
  regionCounts = [1],
  sharedPrivateBytes,
  tables = {},
  ...options
}) {
  const cff2 = layout((at) => {
    const offset = (name) => at[name] ?? 0;
    const privateDict = (index) =>
      cffDict(
        [22, dicts[index].variationIndex ?? 0],
        [19, offset(`subrs${index}`) - offset(`private${index}`)],
      );
    const top = cffDict(
      [17, offset("charstrings")],
      [0x0c24, offset("dicts")],
      ...(select ? [[0x0c25, offset("select")]] : []),
      [24, offset("store")],
    );
    const regions = Math.max(...regionCounts);
    const regionList = words(
      1,
      regions,
      ...Array.from({ length: regions }, () => [0, 16384, 16384]).flat(),
    );
    const dataAt = 8 + regionCounts.length * 4 + regionList.length;
    const data = regionCounts.map((count) =>
      words(0, 0, count, ...Array.from({ length: count }, (_, i) => i)),
    );
    const store = [
      ...u16(1),
      ...u32(8 + regionCounts.length * 4),
      ...u16(regionCounts.length),
      ...data.flatMap((_, index) =>
        u32(dataAt + data.slice(0, index).flat().length),
      ),
      ...regionList,
      ...data.flat(),
    ];
    return [
      ["header", [2, 0, 5, ...u16(top.length)]],
      ["top", top],
      ["globalSubrs", cffIndex(globalSubrs, 2)],
      ["store", [...u16(store.length), ...store]],
      ["charstrings", cffIndex(charstrings, 2)],
      ...dicts.flatMap((dict, index) => [
        [`private${index}`, privateDict(index)],
        [`subrs${index}`, cffIndex(dict.subrs ?? [], 2)],
      ]),
      [
        "dicts",
        cffIndex(
          dicts.map((_, index) =>
            cffDict(
              sharedPrivateBytes
                ? [18, sharedPrivateBytes, offset("shared")]
                : [18, privateDict(index).length, offset(`private${index}`)],
            ),
          ),
          2,
        ),
      ],
      ["select", select ?? []],
      ["shared", Array(sharedPrivateBytes ?? 0).fill(139)],
    ];
  });
  const glyphCount = charstrings.length;
  return sfnt(SFNT_CFF, {
    ...commonTables({ cmap: lettersCmap(glyphCount), ...options, glyphCount }),
    CFF2: cff2,
    ...tables,
  });
}
