import { invalidVrml, vrmlNumbers, type VrmlNode } from "./vrml-fields.js";
import type { ModelBudget } from "./model-package.js";

/** Sky or ground color stops, measured from the zenith or nadir in radians. */
export interface VrmlBackgroundLayer {
  sky: boolean;
  angles: number[];
  /** Ordered, authored sRGB triplets, including the initial pole color. */
  colors: number[];
}

/** Read the sky and ground in draw order, charging the fixed sphere meshes to the decoded budget. */
export function readVrmlBackground(n: VrmlNode, budget: ModelBudget) {
  const layers: VrmlBackgroundLayer[] = [];
  for (const field of ["sky", "ground"]) {
    const colors = vrmlNumbers(n, field + "Color"),
      angles = vrmlNumbers(n, field + "Angle");
    if (!colors.length && !angles.length) continue;
    const sky = field === "sky";
    const lastAngle = sky ? Math.PI : Math.PI / 2;
    if (
      colors.length !== (angles.length + 1) * 3 ||
      colors.some((c) => c < 0 || c > 1) ||
      angles.some((a, i) => a <= (i === 0 ? 0 : angles[i - 1]) || a > lastAngle)
    )
      invalidVrml("Invalid VRML " + field + " color stops.");
    // 33 × 17 vertices with position, normal, UV and RGBA, plus up to 3072 uint16 indices.
    budget.take(33 * 17 * 48 + 3072 * 2 + (angles.length + 1) * 8);
    layers.push({ sky, angles, colors });
  }
  return layers;
}
