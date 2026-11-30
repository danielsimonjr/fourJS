import { resolveMaterialSide, type MaterialSide } from "@fourjs/materials";
import type { Matrix4 } from "@fourjs/math";

import type { RenderItem } from "./render-list.js";

/** Raster face state shared by color, picking and caster draws. States 0–2 encode double/front/back; 3–5 mirror the front winding. */
export function materialFace(
  material:
    { side?: MaterialSide; shadowSide?: MaterialSide | null } | undefined,
  world: Matrix4,
  shadow = false,
  viewMirrored = false,
  colorSide?: MaterialSide,
): number {
  const side = colorSide ?? resolveMaterialSide(material, shadow);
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

function hasTriangleFaces(item: RenderItem): boolean {
  return (
    item.kind !== "particles" &&
    item.kind !== "sprite" &&
    item.geometry.mode === "triangles"
  );
}

/** Selects the raster face for triangle draws; sprites and particle billboards remain two-sided. */
export function renderItemFace(
  item: RenderItem,
  viewMirrored = false,
  shadow = false,
): number {
  return hasTriangleFaces(item)
    ? materialFace(
        item.material,
        item.worldMatrix,
        shadow,
        viewMirrored,
        item.colorSide,
      )
    : 0;
}

/** Expand double-sided transparent triangle draws in back-to-front face order. */
export function orderedTransparentFaces(
  items: readonly RenderItem[],
): readonly RenderItem[] {
  let draws: RenderItem[] | undefined;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (
      item.transparent &&
      hasTriangleFaces(item) &&
      item.material?.side === "double" &&
      !item.material.forceSinglePass
    ) {
      draws ??= items.slice(0, i);
      draws.push(
        { ...item, colorSide: "back" },
        { ...item, colorSide: "front" },
      );
    } else {
      draws?.push(item);
    }
  }
  return draws ?? items;
}
