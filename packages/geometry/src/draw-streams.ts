import type { BufferGeometry } from "./buffer-geometry.js";
import { BufferAttribute } from "./buffer-attribute.js";

/** Explicitly normalize joint influences by their absolute sum. An unweighted
 * vertex falls back to the first joint. Rendering still uses weights as authored. */
export function normalizeSkinWeights(geometry: BufferGeometry): void {
  const weights = geometry.weights;
  if (!weights) return;
  for (let i = 0; i < weights.length; i += 4) {
    const sum =
      Math.abs(weights[i]) +
      Math.abs(weights[i + 1]) +
      Math.abs(weights[i + 2]) +
      Math.abs(weights[i + 3]);
    if (sum === 0) weights.set([1, 0, 0, 0], i);
    else for (let k = i; k < i + 4; k++) weights[k] *= 1 / sum;
  }
  geometry.markDirty();
}

/** Publishes cumulative lineDistance values for non-indexed line pairs.
 * The gap between disconnected segments contributes no distance. */
export function computeLineDistances(geometry: BufferGeometry): BufferGeometry {
  if (geometry.mode !== "lines" || geometry.indices)
    throw new TypeError("Line distances require non-indexed line geometry.");
  const p = geometry.positions;
  const distances = new Float32Array(geometry.vertexCount);
  let length = 0;
  for (let i = 0; i < p.length; i += 6) {
    distances[i / 3] = length;
    length += Math.hypot(
      p[i + 3] - p[i],
      p[i + 4] - p[i + 1],
      p[i + 5] - p[i + 2],
    );
    distances[i / 3 + 1] = length;
  }
  return geometry.setAttribute(
    "lineDistance",
    new BufferAttribute(distances, 1),
  );
}
