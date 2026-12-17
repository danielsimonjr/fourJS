import type { BufferGeometry } from "./buffer-geometry.js";

/** Shape of a traveling wave in local mesh units. */
export interface WaveOptions {
  /** Positions at or below this X coordinate stay fixed. */
  readonly startX: number;
  /** X coordinate at which the wave reaches its full amplitude. */
  readonly fullX: number;
  /** Local distance per cycle, greater than zero. */
  readonly wavelength: number;
}

/** Animate a mesh along local X with independent vertical and lateral displacement.
 * Captures the rest pose once. Give each animated mesh its own geometry. This
 * controller writes only the base streams, before any skinning or morphing.
 */
export class WaveDeformer {
  readonly #rest: Float32Array;
  readonly #normals?: Float32Array;
  readonly #tangents?: Float32Array;
  readonly #waveNumber: number;
  readonly #start: number;
  readonly #width: number;

  constructor(
    private readonly geometry: BufferGeometry,
    options: WaveOptions,
  ) {
    const { startX, fullX, wavelength } = options;
    this.#start = startX;
    this.#width = fullX - startX;
    this.#waveNumber = (2 * Math.PI) / wavelength;
    if (
      !Number.isFinite(this.#width) ||
      this.#width <= 0 ||
      !Number.isFinite(this.#waveNumber) ||
      this.#waveNumber <= 0
    )
      throw new RangeError(
        "Wave needs a finite increasing X range and a positive finite wavelength.",
      );
    if (geometry.disposed)
      throw new TypeError("Cannot bind a disposed geometry.");
    this.#rest = geometry.positions.slice();
    this.#normals = geometry.normals?.slice();
    this.#tangents = geometry.tangents?.slice();
  }

  /** Pose the bound geometry in place. Phase is in radians. Positive phase travels
   * toward +X. The Z wave leads the Y wave by a quarter turn. Zero amplitudes
   * restore the rest pose. Call again with the same inputs to reproduce a frame.
   */
  update(phase: number, amplitudeY: number, amplitudeZ = 0): void {
    const g = this.geometry;
    if (g.disposed) throw new TypeError("Cannot pose a disposed geometry.");
    if (
      !Number.isFinite(phase) ||
      !Number.isFinite(Math.fround(amplitudeY)) ||
      !Number.isFinite(Math.fround(amplitudeZ))
    )
      throw new RangeError("Wave phase and amplitudes must be finite.");
    const positions = g.positions,
      normals = g.normals,
      tangents = g.tangents;
    const p = this.#rest,
      n = this.#normals,
      t = this.#tangents;
    if (!amplitudeY && !amplitudeZ) {
      positions.set(p);
      if (n) normals!.set(n);
      if (t) tangents!.set(t);
      g.markDirty();
      return;
    }
    for (let i = 0, j = 0; i < p.length; i += 3, j += 4) {
      const x = p[i] - this.#start;
      if (x <= 0) continue;
      const u = Math.min(1, x / this.#width);
      const fade = u * u * (3 - 2 * u),
        slope = (6 * u * (1 - u)) / this.#width;
      const angle = x * this.#waveNumber - phase;
      const sin = Math.sin(angle),
        cos = Math.cos(angle);
      positions[i + 1] = p[i + 1] + amplitudeY * fade * sin;
      positions[i + 2] = p[i + 2] + amplitudeZ * fade * cos;
      const dy = amplitudeY * (slope * sin + fade * this.#waveNumber * cos);
      const dz = amplitudeZ * (slope * cos - fade * this.#waveNumber * sin);
      // Transform tangents by the shear Jacobian and normals by its inverse transpose.
      if (n) {
        const nx = n[i] - dy * n[i + 1] - dz * n[i + 2];
        const scale = 1 / (Math.hypot(nx, n[i + 1], n[i + 2]) || 1);
        normals![i] = nx * scale;
        normals![i + 1] = n[i + 1] * scale;
        normals![i + 2] = n[i + 2] * scale;
      }
      if (t) {
        const ty = t[j + 1] + dy * t[j],
          tz = t[j + 2] + dz * t[j];
        const scale = 1 / (Math.hypot(t[j], ty, tz) || 1);
        tangents![j] = t[j] * scale;
        tangents![j + 1] = ty * scale;
        tangents![j + 2] = tz * scale;
      }
    }
    g.markDirty();
  }
}
