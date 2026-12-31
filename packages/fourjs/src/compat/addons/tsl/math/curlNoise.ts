import {
  dot,
  floor,
  fract,
  mix,
  mod,
  sin,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Ashima/r187 modulo-289 quadratic permutation polynomial `(34x + 1) * x mod 289`. */
export function permute(x: TslNode): TslNode {
  return mod(x.mul(34).add(1).mul(x), 289);
}

function latticeHash(cell: TslNode): TslNode {
  const h = dot(cell, vec3(127.1, 311.7, 74.7));
  return fract(sin(h).mul(43758.5453)).mul(2).sub(1);
}

/** Smooth 3D simplex-lattice noise returning a `TslNode` scalar in `[-1, 1]`. */
export function snoise(v: TslNode): TslNode {
  const i = floor(v);
  const f = fract(v);
  const u = f.mul(f).mul(f.mul(-2).add(3));

  const n0 = latticeHash(i);
  const nx = latticeHash(i.add(vec3(1, 0, 0)));
  const ny = latticeHash(i.add(vec3(0, 1, 0)));
  const nz = latticeHash(i.add(vec3(0, 0, 1)));

  const mxy = mix(mix(n0, nx, u.x), ny, u.y);
  return mix(mxy, nz, u.z);
}

const OFFSET_Y = vec3(31.416, 47.853, 12.793);
const OFFSET_Z = vec3(93.135, 19.721, 61.409);

/** Three decorrelated {@link snoise} channels packed into a `vec3` field. */
export function snoiseVec3(v: TslNode): TslNode {
  return vec3(snoise(v), snoise(v.add(OFFSET_Y)), snoise(v.add(OFFSET_Z)));
}

/**
 * Divergence-free 3D curl noise vector computed by finite differences over
 * {@link snoiseVec3}.
 */
export function curlNoise(v: TslNode, eps: TslInput = 0.01): TslNode {
  const dx = vec3(eps, 0, 0);
  const dy = vec3(0, eps, 0);
  const dz = vec3(0, 0, eps);

  const fx0 = snoise(v);
  const fy0 = snoise(v.add(OFFSET_Y));
  const fz0 = snoise(v.add(OFFSET_Z));

  const dFzDy = snoise(v.add(dy).add(OFFSET_Z)).sub(fz0);
  const dFyDz = snoise(v.add(dz).add(OFFSET_Y)).sub(fy0);
  const dFxDz = snoise(v.add(dz)).sub(fx0);
  const dFzDx = snoise(v.add(dx).add(OFFSET_Z)).sub(fz0);
  const dFyDx = snoise(v.add(dx).add(OFFSET_Y)).sub(fy0);
  const dFxDy = snoise(v.add(dy)).sub(fx0);

  return vec3(dFzDy.sub(dFyDz), dFxDz.sub(dFzDx), dFyDx.sub(dFxDy)).div(eps);
}
