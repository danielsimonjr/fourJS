import type { SurfaceHit } from "./ray-index.js";
import type { TraceTexture } from "./trace-types.js";
import type { Vec } from "./types.js";

// Decode color before interpolation. Every other channel is linear data.
const srgb = Float64Array.from({ length: 256 }, (_, i) => {
  const u = i / 255;
  return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4;
});

function address(x: number, size: number, wrap: TraceTexture["wrapS"]) {
  if (x >= 0 && x < size) return x;
  if (wrap === "clamp-to-edge") return x < 0 ? 0 : size - 1;
  const span = wrap === "mirrored-repeat" ? 2 * size : size;
  const wrapped = ((x % span) + span) % span;
  return wrapped < size ? wrapped : span - 1 - wrapped;
}

function scalar(
  image: TraceTexture,
  x: number,
  y: number,
  channel: number,
  color: boolean,
) {
  const i = address(x, image.width, image.wrapS);
  const j = address(y, image.height, image.wrapT);
  const value = image.rgba[4 * (i + j * image.width) + channel];
  return color ? srgb[value] : value / 255;
}

/** Sample a single base-level component in the editor's bottom-left UV space. */
export function channel(
  image: TraceTexture,
  u: number,
  v: number,
  k: number,
  color = false,
) {
  const x = u * image.width,
    y = v * image.height;
  if (image.filter !== "linear")
    return scalar(image, Math.floor(x), Math.floor(y), k, color);
  const a = Math.floor(x - 0.5),
    b = Math.floor(y - 0.5);
  const s = x - 0.5 - a,
    t = y - 0.5 - b;
  return (
    (1 - t) *
      ((1 - s) * scalar(image, a, b, k, color) +
        s * scalar(image, a + 1, b, k, color)) +
    t *
      ((1 - s) * scalar(image, a, b + 1, k, color) +
        s * scalar(image, a + 1, b + 1, k, color))
  );
}

/** Sample three linear channels from a color texture. */
export function colorMap(image: TraceTexture, u: number, v: number): Vec {
  return [
    channel(image, u, v, 0, true),
    channel(image, u, v, 1, true),
    channel(image, u, v, 2, true),
  ];
}

function cross(a: Vec, b: Vec): Vec {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function dot(a: Vec, b: Vec) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Reconstruct a tangent frame from the posed triangle. Preserve mirrored UV
 * handedness. Degenerate triangles and zero slopes use the input normal.
 */
export function detailNormal(
  hit: SurfaceHit,
  n: Vec,
  u: number,
  v: number,
): Vec {
  const { mesh, a, b, c } = hit;
  const { uvs, positions: p, maps } = mesh;
  if (!uvs || (!maps?.normal && !maps?.bump)) return n;
  const du = uvs[2 * b] - uvs[2 * a],
    dv = uvs[2 * b + 1] - uvs[2 * a + 1];
  const du2 = uvs[2 * c] - uvs[2 * a],
    dv2 = uvs[2 * c + 1] - uvs[2 * a + 1];
  const det = du * dv2 - dv * du2;
  if (Math.abs(det) < 1e-12) return n;
  const t: Vec = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const x = p[3 * a + i];
    t[i] =
      ((p[3 * b + i] - x) * dv2 - (p[3 * c + i] - x) * dv) * Math.sign(det);
  }
  const offset = dot(n, t);
  for (let i = 0; i < 3; i++) t[i] -= n[i] * offset;
  const length = Math.sqrt(dot(t, t));
  if (!(length > 1e-14)) return n;
  for (let i = 0; i < 3; i++) t[i] /= length;
  const bitangent = cross(n, t);
  let x = 0,
    y = 0,
    z = 1;
  if (maps.normal) {
    const scale = mesh.normalScale ?? 1;
    x = (channel(maps.normal, u, v, 0) * 2 - 1) * scale;
    y = (channel(maps.normal, u, v, 1) * 2 - 1) * (mesh.normalScaleY ?? scale);
    z = channel(maps.normal, u, v, 2) * 2 - 1;
  }
  if (maps.bump) {
    const h = maps.bump;
    const factor = (mesh.bumpScale ?? 1) * 0.5;
    // The worker has no screen derivatives. Use centered texel gradients.
    x +=
      factor *
      (channel(h, u - 1 / h.width, v, 0) - channel(h, u + 1 / h.width, v, 0));
    y +=
      factor *
      (channel(h, u, v - 1 / h.height, 0) - channel(h, u, v + 1 / h.height, 0));
  }
  y *= Math.sign(det * dot(n, hit.normal));
  const mapped: Vec = [0, 0, 0];
  for (let i = 0; i < 3; i++)
    mapped[i] = t[i] * x + bitangent[i] * y + n[i] * z;
  const size = Math.sqrt(dot(mapped, mapped));
  if (!(size > 1e-14)) return n;
  for (let i = 0; i < 3; i++) mapped[i] /= size;
  return mapped;
}
