/**
 * Independent expected values for the r187 `nodes/utils` loop, sampling,
 * rotation and mip helpers. Plain arithmetic only: no renderer, no `three` and
 * no fourJS import, so a wrong graph fails even when both renderers agree.
 */

/** `log2` of the largest base-level dimension — r187 `MaxMipLevelNode.update`. */
export function expectedMaxMipLevel(width, height) {
  return Math.log2(Math.max(width, height));
}

/** Bounded accumulation: `start + step * iterations`. */
export function expectedLoopAccumulator(start, step, iterations) {
  return start + step * iterations;
}

/**
 * `Rx · Ry · Rz · position` — r187 `RotateNode.setup`'s XYZ Euler chain. The
 * entries are the product of the three column-major rotation matrices in that
 * file, reduced to its 3×3 rotation block.
 */
export function expectedRotateXyz(position, [rx, ry, rz]) {
  const [cx, sx, cy, sy, cz, sz] = [
    Math.cos(rx),
    Math.sin(rx),
    Math.cos(ry),
    Math.sin(ry),
    Math.cos(rz),
    Math.sin(rz),
  ];
  const chain = [
    [cy * cz, -cy * sz, sy],
    [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy],
    [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy],
  ];
  return chain.map(
    (row) => row[0] * position[0] + row[1] * position[1] + row[2] * position[2],
  );
}

/** `sample(callback)` with r187's default UV: `vec4(uv.x, 0.25, uv.y, 1)`. */
export function expectedSampleUv(x, y) {
  return [x, 0.25, y, 1];
}

/** `DebugNode` passthrough of `vec4(0.2 + 0.5x, 0.2 + 0.25y, 0.6, 1)`. */
export function expectedDebugColor(x, y) {
  return [0.2 + x * 0.5, 0.2 + y * 0.25, 0.6, 1];
}

/** `overloadingFn` picking `float → x·0.5+0.1` and `vec2 → v.yx` at y = 0.5. */
export function expectedOverload(x) {
  return [x * 0.5 + 0.1, 0.5, x, 1];
}

/**
 * r187 `matcapUV` in `nodes/utils/MatcapUV.js`: `x = normalize(d.z, 0, -d.x)`,
 * `y = cross(d, x)` and `uv = (x·n, y·n) * 0.495 + 0.5`.
 */
export function expectedMatcapUv(direction, normal) {
  const d = normalized(direction);
  const x = normalized([d[2], 0, -d[0]]);
  const y = cross(d, x);
  return [dot(x, normal) * 0.495 + 0.5, dot(y, normal) * 0.495 + 0.5];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalized(v) {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

/** Linear blend of two normals, renormalized once — the vertex-varying order. */
export function lerpNormal(a, b, t) {
  return normalized([
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]);
}
