import { Vector3 as NativeVector3 } from "@fourjs/math";
import { VoxelConeTracer, type VoxelIrradianceVolume } from "@fourjs/render";
import { Box3, Vector3 } from "../../../math.js";
import { VXGIVolume } from "./VXGIVolume.js";

/** Hemisphere diffuse gather options for voxel cone tracing. */
export interface VXGIGatherOptions {
  readonly coneCount?: number;
  readonly maxDistance?: number;
  readonly aoDistance?: number;
  readonly coneAngle?: number;
  readonly normalOffset?: number;
  readonly sample?: number;
}

/** Result of a diffuse hemisphere gather over a voxel field. */
export interface VXGIGatherResult {
  readonly color: Vector3;
  readonly ao: number;
}

function resolveNativeVolume(
  source: VXGIVolume | VoxelIrradianceVolume,
): VoxelIrradianceVolume {
  if (source instanceof VXGIVolume) {
    if (!source.volume) {
      throw new RangeError("VXGIVolume must be updated before cone tracing.");
    }
    return source.volume;
  }
  return source;
}

/** Creates a native `@fourjs/render` {@link VoxelConeTracer} for a baked VXGI volume. */
export function createConeTracer(
  volume: VXGIVolume | VoxelIrradianceVolume,
  stepScale = 0.5,
): VoxelConeTracer {
  return new VoxelConeTracer(resolveNativeVolume(volume), { stepScale });
}

/** Computes the entry and exit ray distances `[tNear, tFar]` against an axis-aligned volume box. */
export function intersectVolume(
  origin: Vector3,
  direction: Vector3,
  bounds: Box3,
): [number, number] | null {
  let tMin = -Infinity;
  let tMax = Infinity;
  const o = [origin.x, origin.y, origin.z];
  const d = [direction.x, direction.y, direction.z];
  const bMin = [bounds.min.x, bounds.min.y, bounds.min.z];
  const bMax = [bounds.max.x, bounds.max.y, bounds.max.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < bMin[i] || o[i] > bMax[i]) return null;
      continue;
    }
    let t1 = (bMin[i] - o[i]) / d[i];
    let t2 = (bMax[i] - o[i]) / d[i];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  if (tMax < 0) return null;
  return [Math.max(0, tMin), tMax];
}

/** Traces a single directional cone through a voxel field and returns premultiplied radiance and opacity. */
export function sampleDirectional(
  volumeOrTracer: VXGIVolume | VoxelIrradianceVolume | VoxelConeTracer,
  origin: Vector3,
  direction: Vector3,
  tanHalfAngle = Math.tan(Math.PI / 8),
  maxDistance = 0,
): { color: Vector3; alpha: number; ao: number } {
  const tracer =
    volumeOrTracer instanceof VoxelConeTracer
      ? volumeOrTracer
      : createConeTracer(volumeOrTracer);
  const dir = new NativeVector3(
    direction.x,
    direction.y,
    direction.z,
  ).normalize();
  const out = tracer.trace(
    new NativeVector3(origin.x, origin.y, origin.z),
    dir,
    { tanHalfAngle, maxDistance, aoDistance: maxDistance },
  );
  return {
    color: new Vector3(out.color.x, out.color.y, out.color.z),
    alpha: out.alpha,
    ao: out.ao,
  };
}

/** Evaluates cosine-weighted diffuse GI irradiance and mean AO over a surface hemisphere. */
export function gather(
  volumeOrTracer: VXGIVolume | VoxelIrradianceVolume | VoxelConeTracer,
  position: Vector3,
  normal: Vector3,
  options: VXGIGatherOptions = {},
): VXGIGatherResult {
  const tracer =
    volumeOrTracer instanceof VoxelConeTracer
      ? volumeOrTracer
      : createConeTracer(volumeOrTracer);
  const sampler = tracer.gatherSampler({
    coneCount: options.coneCount,
    maxDistance: options.maxDistance,
    aoDistance: options.aoDistance,
    coneAngle: options.coneAngle,
    normalOffset: options.normalOffset,
  });
  const out = new NativeVector3();
  const ao = sampler(
    new NativeVector3(position.x, position.y, position.z),
    new NativeVector3(normal.x, normal.y, normal.z),
    options.sample ?? 0,
    out,
  );
  return {
    color: new Vector3(out.x, out.y, out.z),
    ao,
  };
}
