import type { ColorRGBA, Vector2, Vector3 } from "@fourjs/math";
import type { BufferAttribute } from "./buffer-attribute.js";
import type { BufferGeometry } from "./buffer-geometry.js";

/** Optional sample destinations. Missing normals use the face normal. Missing UVs or colors leave the corresponding destination unchanged. */
export interface SurfaceSampleAttributes {
  readonly normal?: Vector3;
  readonly uv?: Vector2;
  readonly color?: ColorRGBA;
}

/** Samples indexed or sequential triangle surfaces in local coordinates.
 * Pass an explicit random source returning values in [0,1) for reproducible scattering.
 * Optional nonnegative per-vertex weights bias each face by its mean weight.
 * Pass a named vertex stream to use its decoded first component and track its edits.
 * Mark edited geometry dirty; call rebuild after changing the external weights.
 */
export class MeshSurfaceSampler {
  #cumulative = new Float64Array(0);
  #version = -1;
  #weightAttribute?: BufferAttribute;
  #weightVersion = -1;

  constructor(
    readonly geometry: BufferGeometry,
    private random: () => number,
    private weights?: ArrayLike<number> | string,
  ) {
    this.rebuild();
  }

  /** Recalculates the cumulative face areas after shape or weighting changes. */
  rebuild(): this {
    return this.setWeights(this.weights);
  }

  /** Replaces the random source without rebuilding the face distribution. */
  setRandomGenerator(random: () => number): this {
    this.random = random;
    return this;
  }

  /** Rebuilds with a new vertex weight source. Omit it to sample by area alone. */
  setWeights(weights?: ArrayLike<number> | string): this {
    const g = this.geometry;
    if (g.disposed || g.mode !== "triangles")
      throw new RangeError("Surface sampling requires live triangle geometry.");
    const attribute =
      typeof weights === "string" ? g.getAttribute(weights) : undefined;
    if (typeof weights === "string" && attribute?.rate !== "vertex")
      throw new RangeError("Expected a named per-vertex sampling attribute.");
    const values = typeof weights === "string" ? undefined : weights;
    if (values && values.length !== g.vertexCount)
      throw new RangeError("Expected one sampling weight per vertex.");
    const weightAt = attribute
      ? (index: number) => attribute.getX(index)
      : values
        ? (index: number) => values[index]
        : undefined;
    const areas = new Float64Array(g.drawCount / 3);
    let total = 0;
    for (let f = 0; f < areas.length; f++) {
      const i = 3 * f,
        a = g.indices?.[i] ?? i,
        b = g.indices?.[i + 1] ?? i + 1,
        c = g.indices?.[i + 2] ?? i + 2;
      const p = g.positions;
      const abx = p[3 * b] - p[3 * a],
        aby = p[3 * b + 1] - p[3 * a + 1],
        abz = p[3 * b + 2] - p[3 * a + 2];
      const acx = p[3 * c] - p[3 * a],
        acy = p[3 * c + 1] - p[3 * a + 1],
        acz = p[3 * c + 2] - p[3 * a + 2];
      let area =
        Math.hypot(
          aby * acz - abz * acy,
          abz * acx - abx * acz,
          abx * acy - aby * acx,
        ) / 2;
      if (weightAt) {
        const wa = weightAt(a),
          wb = weightAt(b),
          wc = weightAt(c);
        if (Math.min(wa, wb, wc) < 0)
          throw new RangeError("Sampling weights must be nonnegative.");
        area *= wa / 3 + wb / 3 + wc / 3;
      }
      total += area;
      areas[f] = total;
    }
    if (!Number.isFinite(total) || total <= 0)
      throw new RangeError("Expected a finite, positive weighted mesh area.");
    this.weights = weights;
    this.#cumulative = areas;
    this.#weightAttribute = attribute;
    this.#weightVersion = attribute?.version ?? -1;
    this.#version = g.version;
    return this;
  }

  /** Draws a face by area, writes a barycentric surface point and returns the face index. */
  sample(position: Vector3, attributes?: SurfaceSampleAttributes): number {
    const g = this.geometry;
    if (
      g.version !== this.#version ||
      g.disposed ||
      (this.#weightAttribute?.version ?? -1) !== this.#weightVersion
    )
      this.rebuild();
    const areas = this.#cumulative;
    const pick = this.#unit() * areas[areas.length - 1];
    let low = 0,
      high = areas.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (areas[mid] <= pick) low = mid + 1;
      else high = mid;
    }
    const i = 3 * low,
      a = g.indices?.[i] ?? i,
      b = g.indices?.[i + 1] ?? i + 1,
      c = g.indices?.[i + 2] ?? i + 2;
    let u = this.#unit(),
      v = this.#unit();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    function mix(data: Float32Array, size: number, axis: number): number {
      return (
        u * data[size * a + axis] +
        v * data[size * b + axis] +
        w * data[size * c + axis]
      );
    }
    const p = g.positions;
    position.set(mix(p, 3, 0), mix(p, 3, 1), mix(p, 3, 2));
    const normal = attributes?.normal;
    if (normal) {
      if (g.normals)
        normal
          .set(mix(g.normals, 3, 0), mix(g.normals, 3, 1), mix(g.normals, 3, 2))
          .normalize();
      else {
        const x = p[3 * b] - p[3 * a],
          y = p[3 * b + 1] - p[3 * a + 1],
          z = p[3 * b + 2] - p[3 * a + 2];
        const acX = p[3 * c] - p[3 * a],
          acY = p[3 * c + 1] - p[3 * a + 1],
          acZ = p[3 * c + 2] - p[3 * a + 2];
        normal
          .set(y * acZ - z * acY, z * acX - x * acZ, x * acY - y * acX)
          .normalize();
      }
    }
    if (attributes?.uv && g.uvs)
      attributes.uv.set(mix(g.uvs, 2, 0), mix(g.uvs, 2, 1));
    if (attributes?.color && g.colors)
      for (let axis = 0; axis < 4; axis++)
        attributes.color[axis] = mix(g.colors, 4, axis);
    return low;
  }

  /** Reads a single variate from the caller's random source. */
  #unit(): number {
    const u = this.random();
    if (!(u >= 0 && u < 1))
      throw new RangeError("Random source must return a value in [0,1).");
    return u;
  }
}
