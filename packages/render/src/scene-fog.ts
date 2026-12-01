import type { Matrix4 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";

/** Scene haze measured along the camera's forward axis. Color is linear RGB. */
export type SceneFog = {
  /** Optional authored fog name. */
  readonly name?: string;
  readonly color: readonly [number, number, number];
} & (
  | { readonly kind: "linear"; readonly near: number; readonly far: number }
  | { readonly kind: "exp2"; readonly density: number }
);
const fogs = new WeakMap<Node, SceneFog>();

/** Assigns fog to draws under this render root. Pass null to clear it. */
export function setSceneFog(root: Node, fog: SceneFog | null): void {
  if (fog === null) {
    fogs.delete(root);
    return;
  }
  if (fog.color.length !== 3)
    throw new RangeError("Fog color requires three channels.");
  for (const channel of fog.color)
    if (!Number.isFinite(channel) || channel < 0 || channel > 1)
      throw new RangeError("Fog color channels must be in [0, 1].");
  if (fog.kind === "linear") {
    if (
      !Number.isFinite(fog.near) ||
      !Number.isFinite(fog.far) ||
      fog.near < 0 ||
      fog.far <= fog.near
    )
      throw new RangeError("Linear fog requires 0 <= near < far.");
  } else if (fog.kind === "exp2") {
    if (!Number.isFinite(fog.density) || fog.density < 0)
      throw new RangeError("Fog density must be finite and nonnegative.");
  } else throw new RangeError("Unknown fog equation.");
  fogs.set(root, fog);
}

/** Retrieves the fog assigned to a render root. */
export function getSceneFog(root: Node): SceneFog | undefined {
  return fogs.get(root);
}

/** Packs fog color, equation and camera-depth coefficients into four floats. */
export function packViewFog(
  out: Float32Array,
  fog: SceneFog | undefined,
  projection: Matrix4,
): void {
  if (!fog) {
    out.fill(0);
    return;
  }
  const p = projection.elements;
  const linear = fog.kind === "linear";
  const scale = linear ? 1 / (fog.far - fog.near) : fog.density;
  // Two 12-bit channels fit exactly in an f32 mantissa. This leaves two
  // full-precision words for the depth reconstruction, even on tiled cameras.
  const r = Math.round(fog.color[0] * 4095),
    g = Math.round(fog.color[1] * 4095),
    b = Math.round(fog.color[2] * 4095);
  out[0] = r + g * 4096;
  out[1] = b + (linear ? 1 : 2) * 4096;
  out[2] = -scale / p[10];
  out[3] = scale * (p[14] / p[10] - (linear ? fog.near : 0));
}
