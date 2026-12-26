import {
  BufferGeometry,
  projectedExtrusionGeometry,
  applyExtrusionUVs,
  type ExtrudeGeometryOptions,
  type ExtrusionUVMapper,
  extractPathShapes,
  isContourClockwise,
  Path,
  extrudeGeometry,
  mergeGeometries,
  polygonGeometry2D,
} from "@fourjs/geometry";

/** Size in scene units and the drawing direction of typeface.json outlines. */
export interface TypefaceLayoutOptions {
  readonly size?: number;
  readonly direction?: "ltr" | "rtl" | "tb";
}
/** Geometry depth in scene units and maximum curve-flattening error. */
export interface TypefaceGeometryOptions
  extends
    TypefaceLayoutOptions,
    Omit<ExtrudeGeometryOptions, "shape" | "holes" | "depth"> {
  /** Number of segments per glyph Bézier. Omit for adaptive flattening. */
  readonly curveSegments?: number;
  /** Optional per-triangle UV mapping for solid text. */
  readonly uvMapper?: ExtrusionUVMapper;
  readonly depth?: number;
  readonly tolerance?: number;
}

interface Command {
  readonly op: string;
  readonly args: readonly number[];
}
interface Glyph {
  readonly advance: number;
  readonly commands: readonly Command[];
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Expected a typeface.json record.");
  return value as Record<string, unknown>;
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new RangeError(
      "Typeface metrics and coordinates must be finite numbers.",
    );
  return value;
}
function parseOutline(value: unknown): Command[] {
  if (value === undefined || value === "") return [];
  if (typeof value !== "string")
    throw new TypeError("Typeface outlines must be strings.");
  const tokens = value.trim().split(/\s+/);
  const commands: Command[] = [];
  let i = 0;
  while (i < tokens.length) {
    const op = tokens[i++];
    // OpenType outlines may explicitly close a contour; paths close each one at the next move or glyph end.
    if (op === "z" && commands.length) continue;
    const count =
      op === "m" || op === "l" ? 2 : op === "q" ? 4 : op === "b" ? 6 : 0;
    if (
      !count ||
      (commands.length === 0 && op !== "m") ||
      i + count > tokens.length
    )
      throw new RangeError(
        "Invalid typeface outline command or coordinate count.",
      );
    const args = tokens.slice(i, i + count).map((v) => finite(Number(v)));
    commands.push({ op, args });
    i += count;
  }
  return commands;
}

/** Internal OpenType glyphs keyed by index rather than by character. */
export class IndexedGlyphs {
  constructor(
    readonly entries: Record<string, unknown>,
    readonly characters: ReadonlyMap<number, number>,
  ) {}
}

/** An outline font parsed from Three.js typeface.json data, usable without browser font APIs. */
export class TypefaceFont {
  readonly #glyphs = new Map<string, Glyph>();
  readonly #characters?: ReadonlyMap<number, number>;
  readonly #resolution: number;
  readonly #lineHeight: number;
  readonly #ascender: number;
  constructor(data: unknown) {
    const font = record(data),
      box = record(font.boundingBox);
    this.#resolution = finite(font.resolution);
    if (this.#resolution <= 0)
      throw new RangeError("Typeface resolution must be positive.");
    this.#lineHeight =
      finite(box.yMax) - finite(box.yMin) + finite(font.underlineThickness);
    this.#ascender = finite(font.ascender);
    // Many characters can share one outline, so parse each outline once.
    const outlines = new Map<unknown, readonly Command[]>();
    const glyphs = font.glyphs;
    if (glyphs instanceof IndexedGlyphs) this.#characters = glyphs.characters;
    for (const [char, raw] of Object.entries(
      record(glyphs instanceof IndexedGlyphs ? glyphs.entries : glyphs),
    )) {
      const glyph = record(raw);
      const advance = finite(glyph.ha);
      let commands = outlines.get(glyph.o);
      if (!commands) {
        commands = parseOutline(glyph.o);
        outlines.set(glyph.o, commands);
      }
      this.#glyphs.set(char, { advance, commands });
    }
  }
  #lookup(char: string) {
    if (!this.#characters) return this.#glyphs.get(char);
    const index = this.#characters.get(char.codePointAt(0) as number);
    return index === undefined ? undefined : this.#glyphs.get(String(index));
  }
  /** Places one native path per drawable glyph. Newlines advance the baseline and spaces advance the pen. */
  paths(
    text: string,
    { size = 1, direction = "ltr" }: TypefaceLayoutOptions = {},
  ): Path[] {
    if (!Number.isFinite(size) || size <= 0)
      throw new RangeError("Typeface size must be finite and positive.");
    const chars = Array.from(text.replace(/\r\n?/g, "\n"));
    if (direction !== "ltr") chars.reverse();
    const paths: Path[] = [],
      scale = size / this.#resolution;
    let x = 0,
      y = 0;
    for (const char of chars) {
      if (char === "\n") {
        x = 0;
        y -= this.#lineHeight * scale;
        continue;
      }
      const glyph = this.#lookup(char) ?? this.#lookup("?");
      if (!glyph) throw new RangeError("Missing typeface glyph: " + char);
      if (glyph.commands.length) {
        const path = new Path();
        let open = false;
        for (const { op, args } of glyph.commands) {
          const endX = x + args[0] * scale,
            endY = y + args[1] * scale;
          if (op === "m") {
            if (open) path.close();
            path.moveTo(endX, endY);
            open = true;
          } else if (op === "l") path.lineTo(endX, endY);
          else if (op === "q")
            path.quadraticCurveTo(
              x + args[2] * scale,
              y + args[3] * scale,
              endX,
              endY,
            );
          else
            path.cubicCurveTo(
              x + args[2] * scale,
              y + args[3] * scale,
              x + args[4] * scale,
              y + args[5] * scale,
              endX,
              endY,
            );
        }
        path.close();
        paths.push(path);
      }
      if (direction === "tb") y += this.#ascender * scale;
      else x += glyph.advance * scale;
    }
    return paths;
  }

  /** Builds one mesh with optional bevels or a swept path. Axial depth is centered on Z and defaults to flat text. */
  geometry(
    text: string,
    options: TypefaceGeometryOptions = {},
  ): BufferGeometry {
    return geometryFromGlyphPaths(this.paths(text, options), options);
  }
}

/** Builds extruded typeface text using r187 defaults (size 100, depth 50, twelve segments per curve).
 * Caps begin on the XY plane and use material slot 0; walls and bevels use slot 1.
 */
export function textGeometry(
  text = "",
  options: TypefaceGeometryOptions & { readonly font?: TypefaceFont } = {},
): BufferGeometry {
  if (!options.font) {
    const profile = [
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
    ];
    return projectedExtrusionGeometry([profile], 1, { bevelEnabled: true });
  }
  const config = {
    ...options,
    size: options.size ?? 100,
    depth: options.depth ?? 50,
    curveSegments: options.curveSegments ?? 12,
    bevelSize: options.bevelSize ?? 8,
    bevelThickness: options.bevelThickness ?? 10,
  };
  return buildGlyphGeometry(options.font.paths(text, config), config, true);
}

/** Triangulates or extrudes positioned font outlines, keeping inner contours as holes. */
export function geometryFromGlyphPaths(
  paths: readonly Path[],
  options: TypefaceGeometryOptions,
): BufferGeometry {
  return buildGlyphGeometry(paths, options, false);
}

function buildGlyphGeometry(
  paths: readonly Path[],
  options: TypefaceGeometryOptions,
  projected: boolean,
): BufferGeometry {
  const { depth = 0, tolerance = (options.size ?? 1) / 200 } = options;
  if (
    !Number.isFinite(depth) ||
    (!projected && depth < 0) ||
    !Number.isFinite(tolerance) ||
    tolerance <= 0
  )
    throw new RangeError(
      "Typeface geometry needs nonnegative depth and positive tolerance.",
    );
  const parts: BufferGeometry[] = [];
  try {
    const { curveSegments, extrudePath } = options;
    if (
      curveSegments !== undefined &&
      (!Number.isSafeInteger(curveSegments) || curveSegments < 1)
    )
      throw new RangeError("Expected a positive integer curveSegments.");
    for (const path of paths) {
      const regions =
        curveSegments === undefined
          ? path.fillRings(tolerance)
          : extractPathShapes(path, curveSegments);
      for (const { outline, holes } of regions) {
        if (projected) {
          const rings = [outline, ...holes].map((ring, k) =>
            isContourClockwise(ring) === k > 0 ? ring : [...ring].reverse(),
          );
          parts.push(
            projectedExtrusionGeometry(
              rings,
              depth,
              options,
              extrudePath,
              options.capped,
            ),
          );
        } else {
          parts.push(
            depth || extrudePath
              ? extrudeGeometry({ ...options, shape: outline, holes })
              : polygonGeometry2D({ outline, holes }),
          );
        }
        if (options.uvMapper && (projected || depth || extrudePath)) {
          const last = parts.length - 1,
            original = parts[last];
          parts[last] = applyExtrusionUVs(original, options.uvMapper);
          original.dispose();
        }
      }
    }
    if (parts.length === 1) return parts.pop()!;
    if (!parts.length)
      return new BufferGeometry({
        positions: new Float32Array(),
        normals: new Float32Array(),
        uvs: new Float32Array(),
      });
    return mergeGeometries(parts, "preserve");
  } finally {
    for (const part of parts) part.dispose();
  }
}
