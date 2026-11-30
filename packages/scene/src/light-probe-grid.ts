import { Matrix4, SphericalHarmonics3, Vector3 } from "@fourjs/math";
import { Node } from "./node.js";
import { resolveWorldTransform } from "./world-transforms.js";

/** A transformed volume of cell-centered, world-oriented RGB spherical harmonics. */
export class LightProbeGrid extends Node {
  /** Structural discriminator for the scene lighting collector. */
  readonly isLightProbeGrid = true;
  /** Packed linear RGB SH coefficients in X-fastest probe order, 27 floats per probe. */
  readonly coefficients: Float32Array;
  /** Intensity multiplier for the irradiance from this grid. */
  intensity = 1;
  /** Higher priorities replace lower priorities wherever volumes overlap. */
  priority = 0;
  /** Immutable per-axis probe counts. */
  readonly resolution: Readonly<{ x: number; y: number; z: number }>;
  readonly #inverse = new Matrix4();
  readonly #position = new Vector3();
  readonly #normal = new Vector3();
  readonly #sh = new SphericalHarmonics3();

  constructor(
    readonly width = 1,
    readonly height = 1,
    readonly depth = 1,
    nx = Math.max(1, Math.round(width)),
    ny = Math.max(1, Math.round(height)),
    nz = Math.max(1, Math.round(depth)),
  ) {
    super();
    if (![width, height, depth].every((v) => Number.isFinite(v) && v > 0))
      throw new RangeError(
        "Light probe grid dimensions must be positive and finite.",
      );
    if (
      ![nx, ny, nz].every((v) => Number.isSafeInteger(v) && v > 0) ||
      nx * ny * nz > 262144
    )
      throw new RangeError("Light probe grid requires 1 to 262144 probes.");
    this.resolution = Object.freeze({ x: nx, y: ny, z: nz });
    this.coefficients = new Float32Array(nx * ny * nz * 27);
  }

  #index(x: number, y: number, z: number): number {
    const r = this.resolution;
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      !Number.isInteger(z) ||
      x < 0 ||
      x >= r.x ||
      y < 0 ||
      y >= r.y ||
      z < 0 ||
      z >= r.z
    )
      throw new RangeError("Light probe index outside grid.");
    return x + r.x * (y + r.y * z);
  }

  /** Writes one world-oriented probe in L00 through L22 order. */
  setProbe(x: number, y: number, z: number, sh: SphericalHarmonics3): this {
    sh.toArray(this.coefficients, 27 * this.#index(x, y, z));
    return this;
  }

  /** Returns the world-space position of a probe center, including ancestor transforms. */
  getProbePosition(x: number, y: number, z: number, out: Vector3): Vector3 {
    this.#index(x, y, z);
    const r = this.resolution;
    return out
      .set(
        ((x + 0.5) / r.x - 0.5) * this.width,
        ((y + 0.5) / r.y - 0.5) * this.height,
        ((z + 0.5) / r.z - 0.5) * this.depth,
      )
      .applyMatrix4(resolveWorldTransform(this));
  }

  /** Interpolates cell-centered coefficients, applies the r187 normal bias and evaluates diffuse irradiance.
   * Returns false outside the biased bounds and for singular transforms, clearing the destination. */
  sampleIrradiance(position: Vector3, normal: Vector3, out: Vector3): boolean {
    const world = resolveWorldTransform(this);
    if (world.determinantAffine() === 0) {
      out.set(0, 0, 0);
      return false;
    }
    this.#inverse.copy(world).invert();
    const p = this.#position.copy(position).applyMatrix4(this.#inverse);
    const n = this.#normal
      .copy(normal)
      .transformDirection(this.#inverse)
      .normalize();
    const r = this.resolution;
    p.set(
      (p.x / this.width + 0.5) * r.x + 0.5 * n.x,
      (p.y / this.height + 0.5) * r.y + 0.5 * n.y,
      (p.z / this.depth + 0.5) * r.z + 0.5 * n.z,
    );
    if (
      p.x < -0.01 ||
      p.y < -0.01 ||
      p.z < -0.01 ||
      p.x > r.x + 0.01 ||
      p.y > r.y + 0.01 ||
      p.z > r.z + 0.01
    ) {
      out.set(0, 0, 0);
      return false;
    }
    p.set(
      Math.min(r.x - 1, Math.max(0, p.x - 0.5)),
      Math.min(r.y - 1, Math.max(0, p.y - 0.5)),
      Math.min(r.z - 1, Math.max(0, p.z - 0.5)),
    );
    const x = Math.floor(p.x),
      y = Math.floor(p.y),
      z = Math.floor(p.z);
    const fx = p.x - x,
      fy = p.y - y,
      fz = p.z - z;
    this.#sh.zero();
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const offset =
            27 *
            (Math.min(x + dx, r.x - 1) +
              r.x *
                (Math.min(y + dy, r.y - 1) + r.y * Math.min(z + dz, r.z - 1)));
          const weight =
            (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
          for (let i = 0; i < 9; i++) {
            const v = this.#sh.coefficients[i],
              k = offset + 3 * i;
            v.x += this.coefficients[k] * weight;
            v.y += this.coefficients[k + 1] * weight;
            v.z += this.coefficients[k + 2] * weight;
          }
        }
    this.#sh.getIrradianceAt(normal, out).multiplyScalar(this.intensity);
    return true;
  }
}
