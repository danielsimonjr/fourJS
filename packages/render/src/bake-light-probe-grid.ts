import { SphericalHarmonics3, Vector3 } from "@fourjs/math";
import type { LightProbeGrid, Node } from "@fourjs/scene";
import { CubeCamera } from "./cube-camera.js";
import { projectCubeToSH } from "./cube-spherical-harmonics.js";
import type { Renderer } from "./renderer.js";

/** Capture settings and an optional contiguous interval in X-fastest order. */
export interface LightProbeBakeOptions {
  /** Width and height of each HDR cube face. Defaults to 8 texels. */
  cubemapSize?: number;
  /** Near and far clipping distances default to 0.1 and 100 world units. */
  near?: number;
  far?: number;
  /** First probe to capture. Defaults to zero. */
  start?: number;
  /** Number of consecutive probes. Defaults to all remaining probes. */
  count?: number;
  /** Extra full-grid passes that capture the preceding pass's indirect lighting. */
  bounces?: number;
}
const active = new WeakSet<LightProbeGrid>();

/** Captures six HDR faces per probe from the live scene and publishes each completed SH pass atomically. */
export async function bakeLightProbeGrid(
  renderer: Renderer,
  scene: Node,
  grid: LightProbeGrid,
  options: LightProbeBakeOptions = {},
): Promise<void> {
  const total = grid.coefficients.length / 27;
  const {
    start = 0,
    count = total - start,
    bounces = 0,
    cubemapSize = 8,
    near = 0.1,
    far = 100,
  } = options;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(count) ||
    start < 0 ||
    count < 0 ||
    start + count > total
  )
    throw new RangeError("Invalid light probe bake range.");
  if (
    !Number.isSafeInteger(bounces) ||
    bounces < 0 ||
    (bounces > 0 && count !== total)
  )
    throw new RangeError(
      "Bounce passes require a whole grid and a nonnegative integer count.",
    );
  if (count === 0) return;
  if (active.has(grid))
    throw new Error("A bake is already in progress for this grid.");
  const capture = new CubeCamera({ size: cubemapSize, near, far, hdr: true });
  const point = new Vector3(),
    sh = new SphericalHarmonics3(),
    next = new Float32Array(count * 27);
  active.add(grid);
  try {
    for (let pass = 0; pass <= bounces; pass++) {
      for (let i = 0; i < count; i++) {
        const index = start + i,
          r = grid.resolution;
        grid.getProbePosition(
          index % r.x,
          Math.floor(index / r.x) % r.y,
          Math.floor(index / (r.x * r.y)),
          point,
        );
        capture.position.copy(point);
        const visible = grid.visible;
        let readback;
        try {
          if (pass === 0) grid.visible = false;
          readback = capture.update(renderer, scene);
        } finally {
          grid.visible = visible;
        }
        projectCubeToSH(await readback, sh, "exact").toArray(next, i * 27);
      }
      grid.coefficients.set(next, start * 27);
    }
  } finally {
    active.delete(grid);
    capture.dispose();
  }
}
