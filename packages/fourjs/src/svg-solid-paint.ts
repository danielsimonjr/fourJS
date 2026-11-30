import type { SvgDocumentPath } from "@fourjs/geometry";
import { parseColorRGB, srgbToLinearRGB } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";

/** Builds a double-sided unlit material for solid SVG fill or stroke. Returns undefined for absent strokes, none and paint-server URLs. */
export function createSvgSolidPaintMaterial(
  entry: SvgDocumentPath,
  channel: "fill" | "stroke",
): UnlitMaterial | undefined {
  const paint = entry[channel] ?? (channel === "fill" ? "black" : undefined);
  if (!paint || paint === "none" || /^\s*url\(/i.test(paint)) return undefined;
  const rgb = parseColorRGB(paint);
  srgbToLinearRGB(rgb, rgb);
  const opacity = channel === "fill" ? entry.fillOpacity : entry.strokeOpacity;
  // SVGLoader's material helpers use an overall opacity of one when the parsed value is zero.
  return new UnlitMaterial({
    color: [...rgb, 1],
    opacity: (opacity ?? 1) * (entry.opacity || 1),
    transparent: true,
    side: "double",
    depthWrite: false,
  });
}
