import { textGeometry, type TypefaceGeometryOptions } from "@fourjs/text";
import { reserve } from "../../../three-primitive-surface.js";
import type { Font } from "../loaders/FontLoader.js";
import { GeneratedGeometry } from "./generated.js";

/** Text layout, axial or curve extrusion and optional beveled edges. */
export interface TextGeometryParameters extends Omit<
  TypefaceGeometryOptions,
  "uvMode" | "depthOrigin" | "uvMapper" | "tolerance"
> {
  font: Font;
}

/** Extrude native font contours with caps in material slot zero and walls in slot one. */
export class TextGeometry extends GeneratedGeometry<{
  text: string;
  options: TextGeometryParameters | undefined;
}> {
  constructor(text?: string, parameters?: TextGeometryParameters) {
    const value = text ?? "";
    if (!parameters?.font) {
      if (value) throw new TypeError("TextGeometry requires a typeface font.");
      super(undefined, "TextGeometry", { text: value, options: undefined });
      return;
    }
    const {
      font,
      curveSegments = 12,
      steps = 1,
      bevelEnabled = false,
      bevelSegments = 3,
      extrudePath,
    } = parameters;
    const bevels = bevelEnabled && !extrudePath ? bevelSegments : 0;
    if (
      !Number.isSafeInteger(steps) ||
      steps < 1 ||
      !Number.isSafeInteger(bevels) ||
      bevels < 0
    )
      throw new RangeError("Invalid text extrusion subdivisions.");
    // Six vertices per wall step and edge, with up to two cap triangles
    // per contour point including hole bridges.
    reserve(
      font.outlinePoints(value, curveSegments) *
        (6 * (steps + 2 * bevels) + 12),
    );
    super(textGeometry(value, parameters), "TextGeometry", {
      text: value,
      options: { ...parameters },
    });
  }
}
