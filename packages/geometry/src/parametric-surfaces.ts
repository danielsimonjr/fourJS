import type { Vector3 } from "@fourjs/math";

const turn = 2 * Math.PI;

/** Unit square in the XZ plane, sampled by parametricGeometry. */
export function planeSurface(u: number, v: number, out: Vector3): void {
  out.set(u, 0, v);
}

/** A Klein bottle immersion, with U around its cross-section and V around the tube. */
export function kleinSurface(u: number, v: number, out: Vector3): void {
  const angle = turn * v,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const ring = turn * u,
    radius = 2 - c,
    radial = radius * Math.cos(ring);
  const neck = angle < Math.PI;
  out.set(
    3 * c * (1 + s) + (neck ? radial * c : -radial),
    -radius * Math.sin(ring),
    -8 * s - (neck ? radial * s : 0),
  );
}

/** A half-twisted ribbon; its two ends meet with reversed U. */
export function mobiusSurface(u: number, v: number, out: Vector3): void {
  const angle = turn * v,
    offset = u - 0.5,
    radius = 2 + offset * Math.cos(angle / 2);
  out.set(
    radius * Math.cos(angle),
    radius * Math.sin(angle),
    offset * Math.sin(angle / 2),
  );
}

/** A Möbius tube with a rotating elliptical cross-section. */
export function mobiusTubeSurface(u: number, v: number, out: Vector3): void {
  const angle = turn * u,
    half = angle / 2;
  const a = 0.125 * Math.cos(turn * v),
    b = 0.65 * Math.sin(turn * v);
  const radius = 2.25 + a * Math.cos(half) - b * Math.sin(half);
  out.set(
    radius * Math.cos(angle),
    radius * Math.sin(angle),
    a * Math.sin(half) + b * Math.cos(half),
  );
}
