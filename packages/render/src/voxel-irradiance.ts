import { Vector3 } from "@fourjs/math";
import type { IrradianceSampler } from "./light-mapper.js";

/** A single linear RGBA volume level. X varies fastest, then Y, then Z. */
export interface VoxelMipLevel {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly data: Float32Array;
}

/** Prepared world-space voxel fields for diffuse cone tracing, with cubic base voxels. */
export interface VoxelIrradianceVolume {
  readonly boundsMin: readonly [number, number, number];
  readonly voxelSize: number;
  /** Per-axis opacity in RGB, from the finest level to the coarsest. */
  readonly opacity: readonly VoxelMipLevel[];
  /** Premultiplied linear radiance in RGB, surface weight in alpha. */
  readonly radiance?: readonly VoxelMipLevel[];
  /** Optional coarser radiance, six signed-axis blocks packed along X, starting at half resolution. */
  readonly directionalRadiance?: readonly VoxelMipLevel[];
}

/** Distances are measured in world units; a zero maximum traces to the volume boundary. */
export interface VoxelConeOptions {
  tanHalfAngle: number;
  maxDistance?: number;
  /** Omit to skip ambient occlusion. Zero disables the distance falloff. */
  aoDistance?: number;
}

/** Premultiplied incoming radiance, geometric occlusion, and distance-weighted occlusion. */
export interface VoxelConeSample {
  color: Vector3;
  alpha: number;
  ao: number;
}

/** Checks the shape of every authored level before sampling and allows intentionally truncated chains. */
function checkLevels(
  levels: readonly VoxelMipLevel[],
  w: number,
  h: number,
  d: number,
  count: number,
  blocks = 1,
) {
  if (levels.length !== count)
    throw new RangeError("Unexpected voxel mip count.");
  for (const level of levels) {
    if (
      level.width !== w * blocks ||
      level.height !== h ||
      level.depth !== d ||
      !(level.data instanceof Float32Array) ||
      level.data.length !== 4 * w * blocks * h * d
    )
      throw new RangeError("Invalid voxel mip dimensions or data length.");
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
    d = Math.max(1, Math.floor(d / 2));
  }
}

/** Accumulates one clamped, trilinearly filtered RGBA sample. */
function sampleLevel(
  m: VoxelMipLevel,
  u: number,
  v: number,
  w: number,
  scale: number,
  out: Float64Array,
) {
  const x = Math.max(0, Math.min(m.width - 1, u * m.width - 0.5)),
    y = Math.max(0, Math.min(m.height - 1, v * m.height - 0.5)),
    z = Math.max(0, Math.min(m.depth - 1, w * m.depth - 0.5));
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z),
    fx = x - ix,
    fy = y - iy,
    fz = z - iz;
  for (let k = 0; k < 2; k++)
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        const weight =
          scale * (i ? fx : 1 - fx) * (j ? fy : 1 - fy) * (k ? fz : 1 - fz);
        const offset =
          4 *
          (Math.min(ix + i, m.width - 1) +
            m.width *
              (Math.min(iy + j, m.height - 1) +
                m.height * Math.min(iz + k, m.depth - 1)));
        for (let c = 0; c < 4; c++) out[c] += m.data[offset + c] * weight;
      }
}

function sampleMips(
  levels: readonly VoxelMipLevel[],
  u: number,
  v: number,
  w: number,
  lod: number,
  scale: number,
  out: Float64Array,
) {
  const lo = Math.floor(lod),
    fraction = lod - lo;
  sampleLevel(levels[lo], u, v, w, scale * (1 - fraction), out);
  if (fraction > 0) sampleLevel(levels[lo + 1], u, v, w, scale * fraction, out);
}

function noise(x: number, y: number) {
  const dot = x * 0.06711056 + y * 0.00583715;
  const value = 52.9829189 * (dot - Math.floor(dot));
  return value - Math.floor(value);
}

/** CPU world-space cone tracing and progressive irradiance baking over prepared r187-style voxel fields. */
export class VoxelConeTracer {
  readonly #volume: VoxelIrradianceVolume;
  readonly #stepScale: number;
  readonly #maxSteps: number;
  readonly #size: readonly [number, number, number];
  readonly #interval: [number, number] = [0, Infinity];
  readonly #texel = new Float64Array(4);
  constructor(
    volume: VoxelIrradianceVolume,
    options: { stepScale?: number; maxSteps?: number } = {},
  ) {
    const { voxelSize, boundsMin, opacity, radiance, directionalRadiance } =
      volume;
    const base = opacity[0];
    if (
      !base ||
      ![base.width, base.height, base.depth].every(
        (n) => Number.isSafeInteger(n) && n >= 1,
      ) ||
      boundsMin.length !== 3 ||
      !boundsMin.every(Number.isFinite) ||
      !Number.isFinite(voxelSize) ||
      voxelSize <= 0
    )
      throw new RangeError("Invalid voxel volume bounds or size.");
    const levels = opacity.length;
    if (
      levels >
      1 + Math.floor(Math.log2(Math.max(base.width, base.height, base.depth)))
    )
      throw new RangeError("Too many voxel mip levels.");
    checkLevels(opacity, base.width, base.height, base.depth, levels);
    if (radiance)
      checkLevels(
        radiance,
        base.width,
        base.height,
        base.depth,
        directionalRadiance ? 1 : levels,
      );
    if (directionalRadiance) {
      if (!radiance || levels < 2)
        throw new RangeError(
          "Directional radiance needs a base radiance level and coarser opacity.",
        );
      checkLevels(
        directionalRadiance,
        Math.ceil(base.width / 2),
        Math.ceil(base.height / 2),
        Math.ceil(base.depth / 2),
        levels - 1,
        6,
      );
    }
    this.#volume = volume;
    this.#size = [
      base.width * voxelSize,
      base.height * voxelSize,
      base.depth * voxelSize,
    ];
    this.#maxSteps = options.maxSteps ?? 128;
    this.#stepScale = options.stepScale ?? 0.5;
    if (
      !Number.isSafeInteger(this.#maxSteps) ||
      this.#maxSteps < 1 ||
      this.#maxSteps > 4096 ||
      !Number.isFinite(this.#stepScale) ||
      this.#stepScale <= 0
    )
      throw new RangeError("Invalid voxel cone step size or count.");
  }
  /** Traces a normalized world-space direction. Volume data edits are visible on the next query. */
  trace(
    origin: Vector3,
    direction: Vector3,
    options: VoxelConeOptions,
  ): VoxelConeSample {
    if (
      ![origin.x, origin.y, origin.z].every(Number.isFinite) ||
      Math.abs(direction.lengthSq() - 1) > 1e-5 ||
      !Number.isFinite(direction.lengthSq()) ||
      !Number.isFinite(options.tanHalfAngle) ||
      options.tanHalfAngle < 0 ||
      !Number.isFinite(options.maxDistance ?? 0) ||
      (options.maxDistance ?? 0) < 0 ||
      !Number.isFinite(options.aoDistance ?? 0) ||
      (options.aoDistance ?? 0) < 0
    )
      throw new RangeError(
        "Invalid voxel cone origin, direction, angle or distance.",
      );
    const out = { color: new Vector3(), alpha: 0, ao: 0 };
    this.#trace(origin, direction, options, out);
    return out;
  }
  #intersect(origin: Vector3, direction: Vector3) {
    const { boundsMin } = this.#volume;
    let enter = 0,
      exit = Infinity;
    for (let i = 0; i < 3; i++) {
      const c = direction.getComponent(i),
        inv = 1 / (Math.abs(c) < 1e-6 ? 1e-6 : c);
      const start = (boundsMin[i] - origin.getComponent(i)) * inv,
        end = start + this.#size[i] * inv;
      enter = Math.max(enter, Math.min(start, end));
      exit = Math.min(exit, Math.max(start, end));
    }
    this.#interval[0] = enter;
    this.#interval[1] = exit;
    return this.#interval;
  }
  #radiance(u: number, v: number, w: number, lod: number, direction: Vector3) {
    const { radiance, directionalRadiance } = this.#volume,
      q = this.#texel;
    q.fill(0);
    if (directionalRadiance && lod >= 1) {
      const level = lod - 1,
        half = (2 ** Math.ceil(level) * 3) / directionalRadiance[0].width;
      const clampU = Math.max(half, Math.min(1 - half, u));
      for (let axis = 0; axis < 3; axis++) {
        const c = direction.getComponent(axis);
        sampleMips(
          directionalRadiance,
          (2 * axis + Number(c < 0) + clampU) / 6,
          v,
          w,
          level,
          c * c,
          q,
        );
      }
    } else if (radiance)
      sampleMips(radiance, u, v, w, directionalRadiance ? 0 : lod, 1, q);
  }
  /** Finds the first occupied voxel on a camera-to-surface ray and writes its radiance or axis opacity. */
  debugSampler(mode: "radiance" | "opacity", level = 0) {
    const { opacity, boundsMin, voxelSize } = this.#volume;
    if (
      (mode !== "radiance" && mode !== "opacity") ||
      !Number.isFinite(level) ||
      level < 0 ||
      level > opacity.length - 1
    )
      throw new RangeError("Invalid voxel debug field or mip level.");
    const texel = voxelSize * 2 ** level,
      direction = new Vector3();
    const snap = (p: number, axis: number) =>
      ((Math.floor((p - boundsMin[axis]) / texel) + 0.5) * texel) /
      this.#size[axis];
    return (origin: Vector3, surface: Vector3, out: Vector3) => {
      const distance = direction.copy(surface).sub(origin).length();
      direction.normalize();
      const [enter, exit] = this.#intersect(origin, direction);
      const limit = Math.min(exit, distance),
        q = this.#texel;
      out.set(0, 0, 0);
      for (let i = 0, t = enter; i < 512 && t < limit; i++, t += texel / 4) {
        const u = snap(origin.x + t * direction.x, 0),
          v = snap(origin.y + t * direction.y, 1),
          w = snap(origin.z + t * direction.z, 2);
        if (mode === "radiance") this.#radiance(u, v, w, level, direction);
        else {
          q.fill(0);
          sampleMips(opacity, u, v, w, level, 1, q);
        }
        if (q[3] > 0.01) {
          out.set(q[0], q[1], q[2]);
          if (mode === "radiance") out.multiplyScalar(1 / q[3]);
          break;
        }
      }
    };
  }
  #trace(
    origin: Vector3,
    direction: Vector3,
    options: VoxelConeOptions,
    out: VoxelConeSample,
  ) {
    const { boundsMin, voxelSize, opacity, radiance } = this.#volume;
    const [enter, exit] = this.#intersect(origin, direction);
    let t = Math.max(enter, voxelSize);
    const limit = Math.min(exit, options.maxDistance || Infinity);
    const { x, y, z } = direction,
      wx = x * x,
      wy = y * y,
      wz = z * z;
    out.color.set(0, 0, 0);
    out.alpha = 0;
    out.ao = 0;
    for (let i = 0; i < this.#maxSteps && t < limit && out.alpha < 0.98; i++) {
      const lod = Math.min(
        opacity.length - 1,
        Math.log2(Math.max(1, (t * 2 * options.tanHalfAngle) / voxelSize)),
      );
      const u = (origin.x + x * t - boundsMin[0]) / this.#size[0],
        v = (origin.y + y * t - boundsMin[1]) / this.#size[1],
        w = (origin.z + z * t - boundsMin[2]) / this.#size[2];
      const q = this.#texel;
      q.fill(0);
      sampleMips(opacity, u, v, w, lod, 1, q);
      const a =
        1 -
        (1 - Math.max(0, Math.min(1, q[0] * wx + q[1] * wy + q[2] * wz))) **
          this.#stepScale;
      const weight = a * (1 - out.alpha);
      if (radiance && weight > 0) {
        this.#radiance(u, v, w, lod, direction);
        const scale = weight / Math.max(q[3], 0.0001);
        out.color.x += q[0] * scale;
        out.color.y += q[1] * scale;
        out.color.z += q[2] * scale;
      }
      out.alpha += weight;
      if (options.aoDistance !== undefined)
        out.ao +=
          (a * (1 - out.ao)) /
          (1 +
            (options.aoDistance ? t / Math.max(1e-6, options.aoDistance) : 0));
      t += voxelSize * 2 ** lod * this.#stepScale;
    }
  }
  /** Creates a cosine-weighted world-space sampler for LightMapper; sample and texel coordinates rotate its cones. */
  irradianceSampler(coneCount = 8, maxDistance = 0): IrradianceSampler {
    return this.gatherSampler({ coneCount, maxDistance });
  }
  /** Writes cosine-weighted irradiance and returns mean distance-weighted occlusion. */
  gatherSampler({
    coneCount = 3,
    maxDistance = 0,
    aoDistance,
    coneAngle = 40,
    normalOffset = 1.5,
  }: {
    coneCount?: number;
    maxDistance?: number;
    aoDistance?: number;
    coneAngle?: number;
    normalOffset?: number;
  } = {}): (
    position: Vector3,
    normal: Vector3,
    sample: number,
    out: Vector3,
    texelX?: number,
    texelY?: number,
  ) => number {
    if (
      !Number.isFinite(coneAngle) ||
      coneAngle <= 0 ||
      coneAngle >= 180 ||
      !Number.isFinite(normalOffset) ||
      normalOffset < 0
    )
      throw new RangeError("Invalid cone aperture or normal offset.");
    const gather = this.diffuseRadianceSampler(
      coneCount,
      Math.tan((coneAngle * Math.PI) / 360),
      maxDistance,
      normalOffset,
      aoDistance,
    );
    return (p, n, s, out, x = 0.5, y = 0.5) => {
      const shift = s * 5.588238;
      const elevation = noise(x + shift + 5.588238, y + shift + 3.14159),
        rotation = noise(x + shift, y + shift);
      const ao = gather(p, n, rotation, elevation, out);
      out.multiplyScalar(Math.PI);
      return ao;
    };
  }
  /** Averages incident radiance over a stratified hemisphere. Rotation is in turns.
   * Writes linear RGB and returns the mean distance-weighted occlusion when requested.
   */
  diffuseRadianceSampler(
    coneCount: number,
    tanHalfAngle: number,
    maxDistance = 0,
    normalOffset = 1.5,
    aoDistance?: number,
  ): (
    p: Vector3,
    n: Vector3,
    rotation: number,
    elevation: number,
    out: Vector3,
  ) => number {
    if (
      aoDistance !== undefined &&
      (!Number.isFinite(aoDistance) || aoDistance < 0)
    )
      throw new RangeError("Invalid occlusion distance.");
    if (
      !Number.isSafeInteger(coneCount) ||
      coneCount < 1 ||
      coneCount > 256 ||
      !Number.isFinite(maxDistance) ||
      maxDistance < 0
    )
      throw new RangeError("Invalid irradiance cone count or distance.");
    if (
      !Number.isFinite(tanHalfAngle) ||
      tanHalfAngle < 0 ||
      !Number.isFinite(normalOffset) ||
      normalOffset < 0
    )
      throw new RangeError("Invalid cone aperture or normal offset.");
    const origin = new Vector3(),
      tangent = new Vector3(),
      bitangent = new Vector3(),
      direction = new Vector3(),
      cone = { color: new Vector3(), alpha: 0, ao: 0 };
    const options = { tanHalfAngle, maxDistance, aoDistance };
    return (p, n, rotation, elevation, out) => {
      origin.copy(p).addScaledVector(n, normalOffset * this.#volume.voxelSize);
      tangent
        .set(Math.abs(n.y) < 0.99 ? 0 : 1, Math.abs(n.y) < 0.99 ? 1 : 0, 0)
        .crossVectors(n, tangent)
        .normalize();
      bitangent.crossVectors(n, tangent);
      out.set(0, 0, 0);
      let occlusion = 0;
      for (let i = 0; i < coneCount; i++) {
        const h = (i + elevation) / coneCount,
          angle = 2 * Math.PI * (i * 0.618034 + rotation);
        direction
          .copy(n)
          .multiplyScalar(Math.sqrt(1 - h))
          .addScaledVector(tangent, Math.cos(angle) * Math.sqrt(h))
          .addScaledVector(bitangent, Math.sin(angle) * Math.sqrt(h))
          .normalize();
        this.#trace(origin, direction, options, cone);
        out.add(cone.color);
        occlusion += cone.ao;
      }
      out.multiplyScalar(1 / coneCount);
      return occlusion / coneCount;
    };
  }
}
