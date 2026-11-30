import type { Matrix3 } from "@fourjs/math";
import { applySvgInlineStyle } from "./svg-inline-style.js";

/** A color and opacity at an offset on an imported SVG gradient. */
export interface SvgGradientStop {
  readonly offset: number;
  readonly color: string;
  readonly opacity: number;
}

/** Resolved gradient geometry and stops in the paint server's coordinate system. */
export type SvgGradient = {
  readonly gradientUnits: "userSpaceOnUse" | "objectBoundingBox";
  readonly gradientTransform: Matrix3 | null;
  readonly spreadMethod: "repeat" | "reflect" | "pad";
  readonly stops: readonly SvgGradientStop[];
} & (
  | {
      readonly type: "linearGradient";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly type: "radialGradient";
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly fx: number;
      readonly fy: number;
    }
);

const keys = [
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "fx",
  "fy",
  "gradientunits",
  "gradienttransform",
  "spreadmethod",
];

/** An authored paint definition, held until all local href targets have been read. */
export class SvgGradientDefinition {
  readonly attributes = new Map<string, string>();
  stops: SvgGradientStop[] = [];
  readonly href: string | undefined;
  constructor(
    readonly radial: boolean,
    attributes: Map<string, string>,
  ) {
    for (const key of keys) {
      const value = attributes.get(key);
      if (value !== undefined) this.attributes.set(key, value);
    }
    const href = attributes.get("href");
    if (href?.startsWith("#")) this.href = href.slice(1);
  }

  /** Adds a stop using explicit presentation attributes, then inline style defaults. */
  addStop(attributes: Map<string, string>): void {
    const style = new Map<string, string>();
    applySvgInlineStyle(style, attributes.get("style"));
    const clamp = (value: string) =>
      Math.max(0, Math.min(1, parseFloat(value)));
    this.stops.push({
      offset: clamp(attributes.get("offset") || "0"),
      color: attributes.get("stop-color") || style.get("stop-color") || "#000",
      opacity: clamp(
        attributes.get("stop-opacity") || style.get("stop-opacity") || "1",
      ),
    });
  }
}

/** Resolves forward and cyclic local references iteratively and shares inherited stop arrays. */
export function resolveSvgGradients(
  definitions: Map<string, SvgGradientDefinition>,
  transform: (text: string) => Matrix3,
  length: (text: string, fallback: number) => number,
): Map<string, SvgGradient> {
  const result = new Map<string, SvgGradient>();
  const transforms = new Map<string, Matrix3>();
  for (const id of definitions.keys()) {
    const pending = new Set<string>();
    let next: string | undefined = id;
    while (
      next &&
      definitions.has(next) &&
      !result.has(next) &&
      !pending.has(next)
    ) {
      pending.add(next);
      next = definitions.get(next)!.href;
    }
    for (const key of [...pending].reverse()) {
      const entry = definitions.get(key)!;
      const a = entry.attributes;
      const parent = entry.href && definitions.get(entry.href);
      if (parent) {
        for (const [name, value] of parent.attributes)
          if (!a.has(name)) a.set(name, value);
      }
      if (entry.stops.length) entry.stops.sort((a, b) => a.offset - b.offset);
      else if (parent) entry.stops = parent.stops;
      const user = a.get("gradientunits") === "userSpaceOnUse";
      const spread = a.get("spreadmethod");
      const matrix = a.get("gradienttransform");
      if (matrix && !transforms.has(matrix))
        transforms.set(matrix, transform(matrix));
      const base = {
        gradientUnits: user ? "userSpaceOnUse" : "objectBoundingBox",
        spreadMethod:
          spread === "reflect" || spread === "repeat" ? spread : "pad",
        gradientTransform: matrix ? transforms.get(matrix)! : null,
        stops: entry.stops,
      } as const;
      function coord(name: string, fallback: number) {
        const raw = a.get(name);
        if (raw === undefined) return fallback;
        return raw.endsWith("%") ? parseFloat(raw) / 100 : length(raw, 0);
      }
      if (entry.radial) {
        const d = user ? 0 : 0.5,
          cx = coord("cx", d),
          cy = coord("cy", d);
        result.set(key, {
          ...base,
          type: "radialGradient",
          cx,
          cy,
          r: coord("r", d),
          fx: coord("fx", cx),
          fy: coord("fy", cy),
        });
      } else
        result.set(key, {
          ...base,
          type: "linearGradient",
          x1: coord("x1", 0),
          y1: coord("y1", 0),
          x2: coord("x2", user ? 0 : 1),
          y2: coord("y2", 0),
        });
    }
  }
  return result;
}

/** Looks up local SVG paint URLs, including quoted fragment identifiers. */
export function svgGradientPaint(
  gradients: ReadonlyMap<string, SvgGradient>,
  paint: string | undefined,
): SvgGradient | undefined {
  const id =
    paint &&
    /^\s*url\(\s*(?:["']\s*)?#([^)'"\s]+)(?:\s*["'])?\s*\)\s*$/.exec(
      paint,
    )?.[1];
  return id ? gradients.get(id) : undefined;
}
