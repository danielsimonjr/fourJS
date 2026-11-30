import { resolveMaterialSide, type MaterialSide } from "@fourjs/materials";
import type { Matrix4 } from "@fourjs/math";

/** Raster face state shared by color, picking and caster draws. States 0–2 encode double/front/back; 3–5 mirror the front winding. */
export function materialFace(
  material:
    { side?: MaterialSide; shadowSide?: MaterialSide | null } | undefined,
  world: Matrix4,
  shadow = false,
): number {
  const side = resolveMaterialSide(material, shadow);
  return (
    (world.determinantAffine() < 0 ? 3 : 0) +
    (side === "double" ? 0 : side === "front" ? 1 : 2)
  );
}
