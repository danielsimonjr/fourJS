import { geometryPrimitiveRange, type BufferGeometry } from "@fourjs/geometry";
import type { Node } from "@fourjs/scene";
import type { Pickable } from "./pick.js";
import type { StaticTriangleIndex } from "./static-triangle-index.js";
import {
  triangleParameter,
  TrianglePickSurface,
  type TrianglePickSide,
} from "./triangle-data.js";

interface SurfaceMaterial {
  readonly side: TrianglePickSide;
  readonly disposed?: boolean;
}

/** Builds an exact pick candidate for the mesh's current geometry and local bounds.
 * Group definitions, draw intervals and material slots are read at query time.
 * Pass an index built from the same geometry to intersect a frozen vertex snapshot.
 */
export function createMeshPickable(
  node: Node & {
    readonly geometry: BufferGeometry;
    readonly material: SurfaceMaterial | readonly SurfaceMaterial[];
  },
  index?: StaticTriangleIndex,
): Pickable {
  const geometry = node.geometry;
  if (geometry.mode !== "triangles")
    throw new RangeError("Mesh picking requires triangle geometry.");
  const bounds = geometry.computeBounds();
  const scratch = new TrianglePickSurface();
  const pickable: Pickable = {
    node,
    boundsMin: bounds.min,
    boundsMax: bounds.max,
    triangleQuery: {
      intersectRay(origin, direction, surface) {
        let nearest = Infinity;
        const materials = node.material;
        const slots = Array.isArray(materials)
          ? (materials as readonly SurfaceMaterial[])
          : undefined;
        for (const group of slots ? geometry.groups : [undefined]) {
          const slot = group?.materialIndex ?? 0;
          const material = slots ? slots[slot] : (materials as SurfaceMaterial);
          if (!material || material.disposed) continue;
          const { start, count } = geometryPrimitiveRange(geometry, group);
          const end = start + count;
          const side = pickable.side ?? material.side;
          let best = Infinity;
          if (index) {
            const t = index.intersectRay(
              origin,
              direction,
              surface && scratch,
              side,
              start,
              end,
            );
            if (t >= 0) best = t;
          } else {
            for (let corner = start; corner + 2 < end; corner += 3) {
              const t = triangleParameter(
                geometry,
                corner,
                origin,
                direction,
                surface && scratch,
                best,
                side,
              );
              if (t >= 0 && t < best) best = t;
            }
          }
          if (best < nearest) {
            nearest = best;
            if (surface) {
              Object.assign(surface, scratch);
              surface.materialIndex = slot;
            }
          }
        }
        return nearest === Infinity ? -1 : nearest;
      },
    },
  };
  return pickable;
}
