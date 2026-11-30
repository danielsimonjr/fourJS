import { resolveMaterialSide, type MaterialSide } from "@fourjs/materials";
import type { Matrix4 } from "@fourjs/math";

/** Raster face state shared by color, picking and caster draws. States 0–2 encode double/front/back; 3–5 mirror the front winding. */
export function materialFace(
  material:
    { side?: MaterialSide; shadowSide?: MaterialSide | null } | undefined,
  world: Matrix4,
  shadow = false,
  viewMirrored = false,
): number {
  const side = resolveMaterialSide(material, shadow);
  return (
    (world.determinantAffine() < 0 !== viewMirrored ? 3 : 0) +
    (side === "double" ? 0 : side === "front" ? 1 : 2)
  );
}

/** Whether the camera transform and projected XY axes reverse triangle winding. */
export function isViewMirrored(projection: Matrix4, view: Matrix4): boolean {
  const p = projection.elements;
  return p[0] * p[5] - p[1] * p[4] < 0 !== view.determinantAffine() < 0;
}
