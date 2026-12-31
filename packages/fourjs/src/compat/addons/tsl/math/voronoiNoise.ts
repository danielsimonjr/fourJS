import {
  dot,
  float,
  floor,
  fract,
  length,
  lessThan,
  select,
  sin,
  vec2,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Deterministic 2D hash returning a `vec2` in `[0, 1)^2`. */
export function hash2d(p: TslNode): TslNode {
  const q = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(q).mul(43758.5453));
}

/** Deterministic 3D hash returning a `vec3` in `[0, 1)^3`. */
export function hash3d(p: TslNode): TslNode {
  const q = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6)),
  );
  return fract(sin(q).mul(43758.5453));
}

/**
 * 2D Voronoi cellular noise over a 3x3 neighborhood returning
 * `vec3(minDistance, cellX, cellY)`.
 */
export function voronoi2d(p: TslNode, jitter: TslInput = 1): TslNode {
  const n = floor(p);
  const f = fract(p);
  let minDist = float(8);
  let bestCell = vec2(0, 0);

  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      const g = vec2(x, y);
      const cell = n.add(g);
      const offset = hash2d(cell).mul(jitter);
      const d = length(g.add(offset).sub(f));
      const closer = lessThan(d, minDist);
      minDist = select(closer, d, minDist);
      bestCell = select(closer, cell, bestCell);
    }
  }
  return vec3(minDist, bestCell.x, bestCell.y);
}

/**
 * 3D Voronoi cellular noise over a 2x2x2 neighborhood returning
 * `vec4(minDistance, cellX, cellY, cellZ)`.
 */
export function voronoi3d(p: TslNode, jitter: TslInput = 1): TslNode {
  const n = floor(p);
  const f = fract(p);
  let minDist = float(8);
  let bestCell = vec3(0, 0, 0);

  for (let z = 0; z <= 1; z++) {
    for (let y = 0; y <= 1; y++) {
      for (let x = 0; x <= 1; x++) {
        const g = vec3(x, y, z);
        const cell = n.add(g);
        const offset = hash3d(cell).mul(jitter);
        const d = length(g.add(offset).sub(f));
        const closer = lessThan(d, minDist);
        minDist = select(closer, d, minDist);
        bestCell = select(closer, cell, bestCell);
      }
    }
  }
  return vec4(minDist, bestCell.x, bestCell.y, bestCell.z);
}
