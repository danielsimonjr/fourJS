import { Vector3 as NativeVector3 } from "@fourjs/math";
import { VoxelConeTracer, type VoxelIrradianceVolume } from "@fourjs/render";
import type { Vector3 } from "../../../math.js";
import { vec3, type TslNode } from "../../../tsl.js";
import { createConeTracer } from "./VXGIConeTracer.js";
import type { VXGIVolume } from "./VXGIVolume.js";

/** Options for VXGI diffuse irradiance evaluation. */
export interface VXGIIrradianceOptions {
  readonly coneCount?: number;
  readonly maxDistance?: number;
}

/** Bound irradiance sampler and TSL node handle for a VXGI voxel field. */
export interface VXGIIrradianceHandle {
  readonly tracer: VoxelConeTracer;
  readonly node: TslNode;
  sample(
    position: Vector3,
    normal: Vector3,
    sampleIndex: number,
    out: Vector3,
  ): Vector3;
}

/**
 * Builds a cosine-weighted diffuse irradiance evaluator backed by native
 * {@link VoxelConeTracer.irradianceSampler}.
 */
export function vxgiIrradiance(
  volumeOrTracer: VXGIVolume | VoxelIrradianceVolume | VoxelConeTracer,
  options: VXGIIrradianceOptions = {},
): VXGIIrradianceHandle {
  const tracer =
    volumeOrTracer instanceof VoxelConeTracer
      ? volumeOrTracer
      : createConeTracer(volumeOrTracer);
  const sampler = tracer.irradianceSampler(
    options.coneCount ?? 8,
    options.maxDistance ?? 0,
  );
  const p = new NativeVector3();
  const n = new NativeVector3();
  const tmp = new NativeVector3();
  return {
    tracer,
    node: vec3(0, 0, 0),
    sample(position, normal, sampleIndex, out) {
      p.set(position.x, position.y, position.z);
      n.set(normal.x, normal.y, normal.z);
      sampler(p, n, sampleIndex, tmp);
      out.set(tmp.x, tmp.y, tmp.z);
      return out;
    },
  };
}
