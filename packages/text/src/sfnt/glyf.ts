/*
 * Reads the outlines of the `glyf` table.
 *
 * Portions are from opentype.js, Copyright (c) 2020 Frederik De Bleser. See
 * ../../OPENTYPE-LICENSE.
 */
import { Cursor, slice } from "./cursor.js";
import type { GlyphOutlines, OpenTypePathCommand } from "./outline.js";
import type { WorkBudget } from "./work-budget.js";

interface OutlinePoint {
  readonly x: number;
  readonly y: number;
  readonly onCurve: boolean;
  readonly endsContour: boolean;
}

/** One component's placement: `x' = xx·x + yx·y + dx`, `y' = xy·x + yy·y + dy`. */
interface Placement {
  readonly xx: number;
  readonly xy: number;
  readonly yx: number;
  readonly yy: number;
  readonly dx: number;
  readonly dy: number;
}

/** The most points one glyph may have, components included. */
const MAXIMUM_GLYPH_POINTS = 65535;

/** The deepest nesting of composite glyphs. `maxp` values stay far below it. */
const MAXIMUM_COMPONENT_DEPTH = 100;

// Simple glyph point flags. The Y flags are the X flags shifted left by one.
const ON_CURVE = 1;
const X_SHORT = 2;
const X_SAME_OR_POSITIVE = 16;
const REPEAT = 8;
/** Marks cubic control points, a proposed addition to the format. */
const CUBIC = 128;

// Composite glyph component flags.
const ARGUMENTS_ARE_WORDS = 1;
const ARGUMENTS_ARE_OFFSETS = 2;
const HAS_SCALE = 8;
const MORE_COMPONENTS = 32;
const HAS_X_AND_Y_SCALE = 64;
const HAS_MATRIX = 128;
const SCALED_OFFSET = 0x800;
const UNSCALED_OFFSET = 0x1000;

/** Reads one axis of a simple glyph: each coordinate is a delta from the last. */
function readCoordinates(
  cursor: Cursor,
  flags: Uint8Array,
  shortFlag: number,
  sameFlag: number,
): number[] {
  let value = 0;
  return Array.from(flags, (flag) => {
    if (flag & shortFlag) {
      const distance = cursor.u8();
      value += flag & sameFlag ? distance : -distance;
    } else if (!(flag & sameFlag)) {
      value += cursor.i16();
    }
    return value;
  });
}

function readSimplePoints(
  cursor: Cursor,
  contourCount: number,
  budget: WorkBudget,
): OutlinePoint[] {
  budget.spend(contourCount);
  const contourEnds = new Set<number>();
  let last = -1;
  for (let contour = 0; contour < contourCount; contour += 1) {
    const end = cursor.u16();
    if (end < last) {
      throw new Error("Glyph contours are out of order");
    }
    contourEnds.add(end);
    last = end;
  }
  const count = last + 1;
  budget.spend(count);
  const instructionBytes = cursor.u16();
  cursor.position += instructionBytes;
  const flags = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) {
    const flag = cursor.u8();
    if (flag & CUBIC && !(flag & ON_CURVE)) {
      throw new Error("Cubic curves in the glyf table are not supported");
    }
    flags[index] = flag;
    if (flag & REPEAT) {
      const repeats = cursor.u8();
      if (index + repeats >= count) {
        throw new Error("Glyph flags repeat past the last point");
      }
      flags.fill(flag, index + 1, index + 1 + repeats);
      index += repeats;
    }
  }
  const xs = readCoordinates(cursor, flags, X_SHORT, X_SAME_OR_POSITIVE);
  const ys = readCoordinates(
    cursor,
    flags,
    X_SHORT << 1,
    X_SAME_OR_POSITIVE << 1,
  );
  return xs.map((x, index) => ({
    x,
    y: ys[index],
    onCurve: (flags[index] & ON_CURVE) !== 0,
    endsContour: contourEnds.has(index),
  }));
}

function placePoint(point: OutlinePoint, place: Placement): OutlinePoint {
  return {
    x: place.xx * point.x + place.yx * point.y + place.dx,
    y: place.xy * point.x + place.yy * point.y + place.dy,
    onCurve: point.onCurve,
    endsContour: point.endsContour,
  };
}

function readMatrix(
  cursor: Cursor,
  flags: number,
): Pick<Placement, "xx" | "xy" | "yx" | "yy"> {
  if (flags & HAS_SCALE) {
    const scale = cursor.f2dot14();
    return { xx: scale, xy: 0, yx: 0, yy: scale };
  }
  if (flags & HAS_X_AND_Y_SCALE) {
    const xx = cursor.f2dot14();
    return { xx, xy: 0, yx: 0, yy: cursor.f2dot14() };
  }
  if (flags & HAS_MATRIX) {
    const xx = cursor.f2dot14();
    const xy = cursor.f2dot14();
    const yx = cursor.f2dot14();
    return { xx, xy, yx, yy: cursor.f2dot14() };
  }
  return { xx: 1, xy: 0, yx: 0, yy: 1 };
}

/** Where a curve from the control point `point` ends when `next` follows it. */
function curveEnd(
  point: OutlinePoint,
  next: OutlinePoint,
): { readonly x: number; readonly y: number } {
  return next.onCurve
    ? next
    : { x: (point.x + next.x) * 0.5, y: (point.y + next.y) * 0.5 };
}

/**
 * Turns contours of on-curve and quadratic control points into path commands.
 * Two neighbouring control points imply an on-curve point halfway between
 * them. A contour starts at its last point when that one is on the curve.
 */
function contoursToCommands(
  points: readonly OutlinePoint[],
): OpenTypePathCommand[] {
  const commands: OpenTypePathCommand[] = [];
  let first = 0;
  for (let last = 0; last < points.length; last += 1) {
    if (!points[last].endsContour) continue;
    const start = points[last].onCurve
      ? points[last]
      : curveEnd(points[last], points[first]);
    commands.push({ type: "M", x: start.x, y: start.y });
    for (let index = first; index <= last; index += 1) {
      const point = points[index];
      if (point.onCurve) {
        commands.push({ type: "L", x: point.x, y: point.y });
      } else {
        const end = curveEnd(point, points[index === last ? first : index + 1]);
        commands.push({
          type: "Q",
          x1: point.x,
          y1: point.y,
          x: end.x,
          y: end.y,
        });
      }
    }
    commands.push({ type: "Z" });
    first = last + 1;
  }
  return commands;
}

/** TrueType outlines from the `glyf` and `loca` tables. */
export class GlyfOutlines implements GlyphOutlines {
  readonly #glyf: DataView;
  readonly #loca: DataView;
  readonly #longOffsets: boolean;
  readonly #glyphCount: number;
  readonly #budget: WorkBudget;
  /** Points of glyphs that composites use, so each is decoded once. */
  readonly #components = new Map<number, readonly OutlinePoint[]>();

  /**
   * Checks that `loca` has an offset for every glyph.
   *
   * @param offsetFormat - `head.indexToLocFormat`: 0 for short offsets, 1 for long ones.
   */
  constructor(
    glyf: DataView,
    loca: DataView,
    offsetFormat: number,
    glyphCount: number,
    budget: WorkBudget,
  ) {
    if (offsetFormat !== 0 && offsetFormat !== 1) {
      throw new Error(`Unknown loca offset format ${offsetFormat}`);
    }
    if (loca.byteLength < (glyphCount + 1) * (offsetFormat ? 4 : 2)) {
      throw new Error(`The loca table is too short for ${glyphCount} glyphs`);
    }
    this.#glyf = glyf;
    this.#loca = loca;
    this.#longOffsets = offsetFormat === 1;
    this.#glyphCount = glyphCount;
    this.#budget = budget;
  }

  outline(glyph: number): OpenTypePathCommand[] {
    return contoursToCommands(this.#points(glyph, []));
  }

  #offset(glyph: number): number {
    return this.#longOffsets
      ? this.#loca.getUint32(glyph * 4)
      : this.#loca.getUint16(glyph * 2) * 2;
  }

  /**
   * Decodes a glyph's points, with its components in place.
   *
   * @param parents - The composites being assembled, outermost first.
   */
  #points(glyph: number, parents: readonly number[]): readonly OutlinePoint[] {
    const start = this.#offset(glyph);
    const end = this.#offset(glyph + 1);
    if (start === end) return [];
    const cursor = new Cursor(slice(this.#glyf, start, end));
    const contourCount = cursor.i16();
    cursor.position += 8; // Skip the bounding box.
    return contourCount < 0
      ? this.#compositePoints(cursor, [...parents, glyph])
      : contourCount === 0
        ? []
        : readSimplePoints(cursor, contourCount, this.#budget);
  }

  #componentPoints(
    glyph: number,
    parents: readonly number[],
  ): readonly OutlinePoint[] {
    if (glyph >= this.#glyphCount) {
      throw new Error(`A composite uses glyph ${glyph}, which does not exist`);
    }
    if (parents.includes(glyph)) {
      throw new Error(`Composite glyph ${glyph} contains itself`);
    }
    if (parents.length > MAXIMUM_COMPONENT_DEPTH) {
      throw new Error("Composite glyphs are nested too deeply");
    }
    let points = this.#components.get(glyph);
    if (!points) {
      points = this.#points(glyph, parents);
      this.#components.set(glyph, points);
    }
    return points;
  }

  #compositePoints(cursor: Cursor, parents: readonly number[]): OutlinePoint[] {
    const points: OutlinePoint[] = [];
    let flags: number;
    do {
      flags = cursor.u16();
      const component = this.#componentPoints(cursor.u16(), parents);
      this.#budget.spend(component.length + 1);
      if (points.length + component.length > MAXIMUM_GLYPH_POINTS) {
        throw new Error("A composite glyph has too many points");
      }
      const place = this.#readPlacement(cursor, flags, points, component);
      for (const point of component) points.push(placePoint(point, place));
    } while (flags & MORE_COMPONENTS);
    return points;
  }

  #readPlacement(
    cursor: Cursor,
    flags: number,
    parent: readonly OutlinePoint[],
    component: readonly OutlinePoint[],
  ): Placement {
    if (flags & ARGUMENTS_ARE_OFFSETS) {
      const words = flags & ARGUMENTS_ARE_WORDS;
      const dx = words ? cursor.i16() : cursor.i8();
      const dy = words ? cursor.i16() : cursor.i8();
      const matrix = readMatrix(cursor, flags);
      return (flags & (SCALED_OFFSET | UNSCALED_OFFSET)) === SCALED_OFFSET
        ? {
            ...matrix,
            dx: matrix.xx * dx + matrix.yx * dy,
            dy: matrix.xy * dx + matrix.yy * dy,
          }
        : { ...matrix, dx, dy };
    }
    // The arguments are point numbers. Move the component's point onto the
    // parent's point.
    const words = flags & ARGUMENTS_ARE_WORDS;
    const parentIndex = words ? cursor.u16() : cursor.u8();
    const componentIndex = words ? cursor.u16() : cursor.u8();
    const matrix = readMatrix(cursor, flags);
    if (parentIndex >= parent.length || componentIndex >= component.length) {
      throw new Error("A composite aligns points that its outlines lack");
    }
    const target = parent[parentIndex];
    const moved = placePoint(component[componentIndex], {
      ...matrix,
      dx: 0,
      dy: 0,
    });
    return { ...matrix, dx: target.x - moved.x, dy: target.y - moved.y };
  }
}
