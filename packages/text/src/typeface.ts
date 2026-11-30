import {
  BufferGeometry,
  projectedExtrusionGeometry,
  applyExtrusionUVs,
  type ExtrudeGeometryOptions,
  type ExtrusionUVMapper,
  type Point2D,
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

/** An outline font parsed from Three.js typeface.json data, usable without browser font APIs. */
export class TypefaceFont {
  readonly #glyphs = new Map<string, Glyph>();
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
    for (const [char, raw] of Object.entries(record(font.glyphs))) {
      const glyph = record(raw);
      this.#glyphs.set(char, {
        advance: finite(glyph.ha),
        commands: parseOutline(glyph.o),
      });
    }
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
      const glyph = this.#glyphs.get(char) ?? this.#glyphs.get("?");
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
  text: string,
  options: TypefaceGeometryOptions & { readonly font: TypefaceFont },
): BufferGeometry {
  const config = {
    ...options,
    size: options.size ?? 100,
    depth: options.depth ?? 50,
    curveSegments: options.curveSegments ?? 12,
    bevelSize: options.bevelSize ?? 8,
    bevelThickness: options.bevelThickness ?? 10,
  };
  return buildGlyphGeometry(config.font.paths(text, config), config, true);
}

/** Samples the quadratic and cubic segments of positioned typeface glyphs at equal parameter intervals. */
function sampleGlyph(path: Path, segments: number): Path {
  const out = new Path({ fillRule: path.fillRule });
  let x = 0,
    y = 0;
  for (const c of path.commands) {
    switch (c.kind) {
      case "close":
        out.close();
        continue;
      case "move":
        out.moveTo(c.x, c.y);
        break;
      case "line":
        out.lineTo(c.x, c.y);
        break;
      case "quadratic":
      case "cubic": {
        for (let k = 1; k <= segments; k++) {
          const t = k / segments,
            s = 1 - t;
          if (c.kind === "quadratic")
            out.lineTo(
              s * s * x + 2 * s * t * c.controlX + t * t * c.x,
              s * s * y + 2 * s * t * c.controlY + t * t * c.y,
            );
          else
            out.lineTo(
              s * s * s * x +
                3 * s * s * t * c.control1X +
                3 * s * t * t * c.control2X +
                t * t * t * c.x,
              s * s * s * y +
                3 * s * s * t * c.control1Y +
                3 * s * t * t * c.control2Y +
                t * t * t * c.y,
            );
        }
        break;
      }
      default:
        throw new TypeError(
          "Fixed glyph segments require line or Bézier outlines.",
        );
    }
    x = c.x;
    y = c.y;
  }
  return out;
}
/** Triangulates or extrudes positioned font outlines, keeping inner contours as holes. */
export function geometryFromGlyphPaths(
  paths: readonly Path[],
  options: TypefaceGeometryOptions,
): BufferGeometry {
  return buildGlyphGeometry(paths, options, false);
}

function signedArea(ring: readonly Point2D[]): number {
  return ring.reduce((sum, p, i) => {
    const next = ring[(i + 1) % ring.length];
    return sum + p.x * next.y - next.x * p.y;
  }, 0);
}
function buildGlyphGeometry(
  paths: readonly Path[],
  options: TypefaceGeometryOptions,
  projected: boolean,
): BufferGeometry {
  const { depth = 0, tolerance = (options.size ?? 1) / 200 } = options;
  if (
    !Number.isFinite(depth) ||
    depth < 0 ||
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
      const glyph =
        curveSegments === undefined ? path : sampleGlyph(path, curveSegments);
      const regions = glyph.fillRings(tolerance);
      if (projected)
        regions.sort(
          (a, b) =>
            Math.abs(signedArea(b.outline)) - Math.abs(signedArea(a.outline)),
        );
      for (const { outline, holes } of regions) {
        if (projected) {
          const orderedHoles = [...holes].sort(
            (a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)),
          );
          const rings = [outline, ...orderedHoles].map((ring, k) => {
            const area = signedArea(ring);
            return (k === 0) === area > 0 ? ring : [...ring].reverse();
          });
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
      return new BufferGeometry({ positions: new Float32Array() });
    const merged = mergeGeometries(parts);
    let start = 0;
    for (const part of parts) {
      for (const group of part.groups)
        merged.addGroup(start + group.start, group.count, group.materialIndex);
      start += part.drawCount;
    }
    return merged;
  } finally {
    for (const part of parts) part.dispose();
  }
}
