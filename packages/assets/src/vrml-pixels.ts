import type { ModelBudget } from "./model-package.js";
import { invalidVrml, vrmlNumbers, type VrmlNode } from "./vrml-fields.js";

/** An embedded VRML97 SFImage expanded to bottom-row-first RGBA8. */
export interface VrmlPixelImage {
  readonly width: number;
  readonly height: number;
  /** Source component count controls the VRML material's color and opacity. */
  readonly components: 1 | 2 | 3 | 4;
  readonly data: Uint8Array;
}

/** Decode packed SFImage intensity, intensity-alpha, RGB or RGBA pixels. */
export function readVrmlPixelImage(
  node: VrmlNode,
  budget: ModelBudget,
): VrmlPixelImage | undefined {
  const values = vrmlNumbers(node, "image", undefined, [0, 0, 0]);
  const [width, height, c] = values;
  if (values.length === 3 && width === 0 && height === 0 && c === 0) return;
  if (
    !Number.isSafeInteger(width) ||
    width <= 0 ||
    !Number.isSafeInteger(height) ||
    height <= 0 ||
    (c !== 1 && c !== 2 && c !== 3 && c !== 4) ||
    values.length - 3 !== width * height
  )
    invalidVrml(
      "Invalid VRML PixelTexture image dimensions, components or texel count.",
    );
  budget.take(4 * width * height);
  const data = new Uint8Array(width * height * 4),
    limit = 2 ** (8 * c);
  for (let i = 3; i < values.length; i++) {
    const p = values[i],
      at = (i - 3) * 4;
    if (!Number.isSafeInteger(p) || p < 0 || p >= limit)
      invalidVrml("Invalid packed VRML PixelTexture texel.");
    const high = p >>> (8 * (c - 1));
    data[at] = high;
    data[at + 1] = c < 3 ? high : p >>> (8 * (c - 2));
    data[at + 2] = c < 3 ? high : p >>> (8 * (c - 3));
    data[at + 3] = c === 2 || c === 4 ? p : 255;
  }
  return { width, height, components: c, data };
}
