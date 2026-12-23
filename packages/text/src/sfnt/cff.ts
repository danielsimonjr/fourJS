/*
 * Reads the outlines of the `CFF ` and `CFF2` tables.
 *
 * Portions are from opentype.js, Copyright (c) 2020 Frederik De Bleser. See
 * ../../OPENTYPE-LICENSE.
 */
import {
  CffIndex,
  dictInteger,
  DictOperator,
  readDict,
  type CffDict,
} from "./cff-data.js";
import { mapCommand, runCharstring } from "./charstring.js";
import { Cursor, slice } from "./cursor.js";
import type { GlyphOutlines, OpenTypePathCommand } from "./outline.js";
import type { WorkBudget } from "./work-budget.js";

/** The subroutines and default variation data of one group of glyphs. */
interface PrivateData {
  readonly subroutines: CffIndex | undefined;
  readonly variationIndex: number;
}

type Matrix = readonly number[];

/**
 * First code, last code and first string id of each run in the Standard
 * Encoding. Its string ids are the same in every CFF font.
 */
const STANDARD_ENCODING_RUNS = [
  [32, 126, 1],
  [161, 175, 96],
  [177, 180, 111],
  [182, 189, 115],
  [191, 191, 123],
  [193, 200, 124],
  [202, 203, 132],
  [205, 208, 134],
  [225, 225, 138],
  [227, 227, 139],
  [232, 235, 140],
  [241, 241, 144],
  [245, 245, 145],
  [248, 251, 146],
] as const;

/** Bounds a font matrix, so that every coordinate stays finite. */
const MAXIMUM_SHAPE_FACTOR = 1e6;

/** The number of glyphs in the predefined ISOAdobe charset. */
const ISO_ADOBE_GLYPHS = 229;

/** Reads the string id of each glyph and returns the first glyph of each id. */
function readCharset(
  view: DataView,
  start: number,
  glyphCount: number,
): ReadonlyMap<number, number> {
  const glyphs = new Map<number, number>();
  const cursor = new Cursor(view, start);
  const format = cursor.u8();
  if (format > 2) throw new Error(`Unknown CFF charset format ${format}`);
  for (let glyph = 1; glyph < glyphCount;) {
    const first = cursor.u16();
    const left = format === 0 ? 0 : format === 1 ? cursor.u8() : cursor.u16();
    for (let id = first; id <= first + left && glyph < glyphCount; id += 1) {
      if (!glyphs.has(id)) glyphs.set(id, glyph);
      glyph += 1;
    }
  }
  return glyphs;
}

/** Reads the font DICT that each glyph uses. */
function readFontDictSelect(
  view: DataView,
  start: number,
  glyphCount: number,
  dictCount: number,
): Uint16Array {
  const selected = new Uint16Array(glyphCount);
  const cursor = new Cursor(view, start);
  const format = cursor.u8();
  if (format === 0) {
    for (let glyph = 0; glyph < glyphCount; glyph += 1) {
      selected[glyph] = cursor.u8();
    }
  } else if (format === 3 || format === 4) {
    const wide = format === 4;
    const rangeCount = wide ? cursor.u32() : cursor.u16();
    let first = wide ? cursor.u32() : cursor.u16();
    if (first !== 0) throw new Error("CFF FDSelect does not start at glyph 0");
    for (let range = 0; range < rangeCount; range += 1) {
      const dict = wide ? cursor.u16() : cursor.u8();
      const next = wide ? cursor.u32() : cursor.u16();
      if (next <= first) throw new Error("CFF FDSelect is out of order");
      selected.fill(dict, first, next);
      first = next;
    }
    if (first !== glyphCount) {
      throw new Error(
        `CFF FDSelect covers ${first} glyphs instead of ${glyphCount}`,
      );
    }
  } else {
    throw new Error(`Unknown CFF FDSelect format ${format}`);
  }
  if (selected.some((dict) => dict >= dictCount)) {
    throw new Error("CFF FDSelect uses a font DICT that does not exist");
  }
  return selected;
}

function readMatrix(dict: CffDict): Matrix | undefined {
  const matrix = dict.get(DictOperator.fontMatrix);
  if (matrix && (matrix.length !== 6 || !(matrix[3] > 0))) {
    throw new Error("The CFF font matrix is not supported");
  }
  return matrix;
}

/** Applies `inner` and then `outer`. */
function multiply(inner: Matrix, outer: Matrix): Matrix {
  const [a, b, c, d, e, f] = inner;
  return [
    a * outer[0] + b * outer[2],
    a * outer[1] + b * outer[3],
    c * outer[0] + d * outer[2],
    c * outer[1] + d * outer[3],
    e * outer[0] + f * outer[2] + outer[4],
    e * outer[1] + f * outer[3] + outer[5],
  ];
}

/**
 * The part of a font matrix that changes the shape of glyphs. Its vertical
 * scale is `1 / unitsPerEm`, which `head` already gives.
 *
 * @returns `undefined` when the matrix only scales, as in nearly every font.
 */
function shapeMatrix(matrix: Matrix | undefined): Matrix | undefined {
  if (!matrix) return undefined;
  const shape = matrix.map((value) => value / matrix[3]);
  if (!shape.every((value) => Math.abs(value) <= MAXIMUM_SHAPE_FACTOR)) {
    throw new Error("The CFF font matrix is not supported");
  }
  const isIdentity = [1, 0, 0, 1, 0, 0].every(
    (value, index) => Math.abs(shape[index] - value) < 1e-5,
  );
  return isIdentity ? undefined : shape;
}

/** PostScript outlines from a `CFF ` or `CFF2` table. */
export class CffOutlines implements GlyphOutlines {
  readonly #table: DataView;
  readonly #budget: WorkBudget;
  readonly #version: number;
  readonly #glyphCount: number;
  readonly #globalSubroutines: CffIndex;
  readonly #charstrings: CffIndex;
  readonly #privates: readonly PrivateData[];
  readonly #matrices: readonly (Matrix | undefined)[];
  /** The font DICT of each glyph, or `undefined` when all use the first. */
  readonly #selected: Uint16Array | undefined;
  /** The charset offset, or `undefined` when glyphs have no character names. */
  readonly #charsetOffset: number | undefined;
  readonly #variationStore: number | undefined;
  #charset: ReadonlyMap<number, number> | undefined;

  constructor(table: DataView, glyphCount: number, budget: WorkBudget) {
    this.#table = table;
    this.#budget = budget;
    this.#glyphCount = glyphCount;
    this.#version = table.getUint8(0);
    if (this.#version !== 1 && this.#version !== 2) {
      throw new Error(`CFF version ${this.#version} is not supported`);
    }
    const { top, globalSubroutines } = this.#readTop();
    this.#globalSubroutines = globalSubroutines;
    if (dictInteger(top, DictOperator.charstringType, 2) !== 2) {
      throw new Error("Only Type 2 charstrings are supported");
    }
    if (dictInteger(top, DictOperator.paintType, 0) !== 0) {
      throw new Error("CFF fonts drawn as strokes are not supported");
    }
    const charstrings = dictInteger(top, DictOperator.charStrings, 0);
    if (charstrings === 0) throw new Error("The CFF font has no charstrings");
    this.#charstrings = new CffIndex(table, charstrings, this.#version);
    if (this.#charstrings.count < glyphCount) {
      throw new Error(
        `The CFF font has ${this.#charstrings.count} of ${glyphCount} glyphs`,
      );
    }

    const store = dictInteger(top, DictOperator.variationStore, 0);
    this.#variationStore = store || undefined;
    const isCid = top.has(DictOperator.registryOrderingSupplement);
    const topMatrix = readMatrix(top);
    if (this.#version === 1 && !isCid) {
      this.#privates = [this.#readPrivate(top)];
      this.#matrices = [shapeMatrix(topMatrix)];
      this.#charsetOffset = dictInteger(top, DictOperator.charset, 0);
      return;
    }

    const dictsOffset = dictInteger(top, DictOperator.fontDicts, 0);
    const selectOffset = dictInteger(top, DictOperator.fontDictSelect, 0);
    if (dictsOffset === 0 || (selectOffset === 0 && this.#version === 1)) {
      throw new Error("The CFF font lacks its font DICTs");
    }
    const index = new CffIndex(table, dictsOffset, this.#version);
    const dicts = Array.from({ length: index.count }, (_, item) =>
      readDict(index.item(item), budget),
    );
    if (selectOffset !== 0) {
      this.#selected = readFontDictSelect(
        table,
        selectOffset,
        glyphCount,
        dicts.length,
      );
    } else if (dicts.length === 0) {
      throw new Error("The CFF font lacks its font DICTs");
    }
    this.#privates = dicts.map((dict) => this.#readPrivate(dict));
    const matrices = dicts.map((dict) => {
      const matrix = readMatrix(dict);
      return matrix && topMatrix
        ? multiply(matrix, topMatrix)
        : (matrix ?? topMatrix);
    });
    const scales = matrices.map((matrix) => matrix?.[3] ?? 0);
    if (scales.some((scale) => Math.abs(scale - scales[0]) > 1e-8)) {
      throw new Error("CFF font DICTs with different scales are not supported");
    }
    this.#matrices = matrices.map(shapeMatrix);
  }

  outline(glyph: number): OpenTypePathCommand[] {
    const commands = this.#run(glyph, false);
    const matrix = this.#matrices[this.#selected?.[glyph] ?? 0];
    if (!matrix) return commands;
    const [a, b, c, d, e, f] = matrix;
    return commands.map((command) =>
      mapCommand(command, (x, y) => [a * x + c * y + e, b * x + d * y + f]),
    );
  }

  /**
   * Decodes one glyph before its font matrix is applied.
   *
   * @param isPart - Whether the glyph is part of an accented character.
   */
  #run(glyph: number, isPart: boolean): OpenTypePathCommand[] {
    const { subroutines, variationIndex } =
      this.#privates[this.#selected?.[glyph] ?? 0];
    return runCharstring(this.#charstrings.item(glyph), {
      version: this.#version,
      globalSubroutines: this.#globalSubroutines,
      localSubroutines: subroutines,
      budget: this.#budget,
      variationIndex,
      regionCount: (index) => this.#regionCount(index),
      standardCharacter: (code) => {
        if (isPart) {
          throw new Error("An accented character is part of another one");
        }
        return this.#run(this.#standardGlyph(code), true);
      },
    });
  }

  #readTop(): { top: CffDict; globalSubroutines: CffIndex } {
    const table = this.#table;
    const headerSize = table.getUint8(2);
    if (this.#version === 2) {
      const topEnd = headerSize + table.getUint16(3);
      return {
        top: readDict(slice(table, headerSize, topEnd), this.#budget),
        globalSubroutines: new CffIndex(table, topEnd, 2),
      };
    }
    const names = new CffIndex(table, headerSize, 1);
    const tops = new CffIndex(table, names.end, 1);
    if (tops.count !== 1) {
      throw new Error(`The CFF table has ${tops.count} fonts instead of one`);
    }
    const strings = new CffIndex(table, tops.end, 1);
    return {
      top: readDict(tops.item(0), this.#budget),
      globalSubroutines: new CffIndex(table, strings.end, 1),
    };
  }

  #readPrivate(dict: CffDict): PrivateData {
    const size = dictInteger(dict, DictOperator.private, 0, 0);
    const offset = dictInteger(dict, DictOperator.private, 0, 1);
    if (size === 0) return { subroutines: undefined, variationIndex: 0 };
    const data = readDict(
      slice(this.#table, offset, offset + size),
      this.#budget,
    );
    const subroutines = dictInteger(data, DictOperator.subroutines, 0);
    return {
      subroutines:
        subroutines === 0
          ? undefined
          : new CffIndex(this.#table, offset + subroutines, this.#version),
      variationIndex: dictInteger(data, DictOperator.variationIndex, 0),
    };
  }

  /** Reads the region count of one item variation data in the variation store. */
  #regionCount(index: number): number {
    if (this.#variationStore === undefined) {
      throw new Error("A charstring blends without variation data");
    }
    // The store starts after a 16-bit length.
    const store = this.#variationStore + 2;
    const count = this.#table.getUint16(store + 6);
    if (!Number.isInteger(index) || index < 0 || index >= count) {
      throw new Error(`The CFF font has no variation data ${index}`);
    }
    const data = store + this.#table.getUint32(store + 8 + index * 4);
    return this.#table.getUint16(data + 4);
  }

  #standardGlyph(code: number): number {
    const run = STANDARD_ENCODING_RUNS.find(
      ([first, last]) => code >= first && code <= last,
    );
    const id = run && run[2] + code - run[0];
    const glyph = id === undefined ? undefined : this.#glyphOfString(id);
    if (glyph === undefined) {
      throw new Error(`The CFF font has no glyph for standard code ${code}`);
    }
    return glyph;
  }

  #glyphOfString(id: number): number | undefined {
    const charset = this.#charsetOffset;
    if (charset === undefined) return undefined;
    if (charset === 0) {
      return id < Math.min(ISO_ADOBE_GLYPHS, this.#glyphCount) ? id : undefined;
    }
    // Charsets 1 and 2 are the predefined Expert sets. They have no letters.
    if (charset <= 2) return undefined;
    this.#charset ??= readCharset(this.#table, charset, this.#glyphCount);
    return this.#charset.get(id);
  }
}
