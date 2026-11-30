import { Box3, type Sphere } from "@fourjs/math";
import type { BufferGeometry } from "./buffer-geometry.js";

function forEachMorphPositionStream(
  geometry: BufferGeometry,
  visit: (positions: Float32Array) => void,
): void {
  if (geometry.positions1) visit(geometry.positions1);
  if (geometry.extraMorphTargets)
    for (const pose of geometry.extraMorphTargets) visit(pose.positions);
}

const targetBox = /* @__PURE__ */ new Box3();
/** Encloses the base mesh and every authored absolute position target in local space. */
export function computeMorphBoundingBox(
  geometry: BufferGeometry,
  out: Box3,
): Box3 {
  const base = geometry.computeBounds();
  out.set(base.min, base.max);
  forEachMorphPositionStream(geometry, (positions) =>
    out.union(targetBox.setFromArray(positions)),
  );
  return out;
}

const box = /* @__PURE__ */ new Box3();
/** Bounds base and authored morph vertices about their combined bounding box midpoint. */
export function computeMorphBoundingSphere(
  geometry: BufferGeometry,
  out: Sphere,
): Sphere {
  computeMorphBoundingBox(geometry, box);
  if (box.isEmpty()) return out.makeEmpty();
  box.getCenter(out.center);
  const { x, y, z } = out.center;
  let farthest = 0;
  function enclose(positions: Float32Array) {
    for (let i = 0; i < positions.length; i += 3) {
      const dx = positions[i] - x,
        dy = positions[i + 1] - y,
        dz = positions[i + 2] - z;
      farthest = Math.max(farthest, dx * dx + dy * dy + dz * dz);
    }
  }
  enclose(geometry.positions);
  forEachMorphPositionStream(geometry, enclose);
  out.radius = Math.sqrt(farthest);
  return out;
}
