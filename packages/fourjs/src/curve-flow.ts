import type { BufferGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import {
  computePathFrames,
  type ArcLengthPath,
  type PathFrames,
} from "@fourjs/motion";

/** How local X distances are placed along the curve. Y and Z locate each cross section. */
export interface CurveFlowOptions {
  /** Distance along the path, in scene units, at the local X origin. */
  readonly distance?: number;
  /** Local X coordinate of the object's anchor. Defaults to zero. */
  readonly originX?: number;
  /** Disable bending to place the whole object rigidly in the anchor frame. */
  readonly bend?: boolean;
}

type FlowPath = Pick<ArcLengthPath, "length" | "getPointAt" | "getTangentAt">;

/** Bakes mesh coordinates into transported frames along a distance-parameterized curve.
 * Construct a new flow after changing the curve. Baked meshes can render, export and participate in picking.
 */
export class CurveFlow {
  readonly #frames: PathFrames;
  readonly #length: number;
  constructor(
    private readonly path: FlowPath,
    segments = 64,
    private readonly closed = false,
  ) {
    this.#length = path.length;
    if (!Number.isFinite(this.#length) || this.#length <= 0)
      throw new RangeError("Curve flow needs a finite positive path length.");
    this.#frames = computePathFrames(path, segments, closed);
  }

  /** Returns independent geometry. Open ends extend along the endpoint tangents; closed paths wrap. */
  deform(
    source: BufferGeometry,
    { distance = 0, originX = 0, bend = true }: CurveFlowOptions = {},
  ): BufferGeometry {
    if (!Number.isFinite(distance) || !Number.isFinite(originX))
      throw new RangeError("Curve flow offsets must be finite.");
    const center = new Vector3(),
      tangent = new Vector3(),
      normal = new Vector3(),
      binormal = new Vector3();
    const frames = this.#frames,
      segments = frames.tangents.length - 1;
    const length = this.#length,
      closed = this.closed,
      path = this.path;
    let previous = NaN;
    function frame(at: number) {
      if (at === previous) return;
      previous = at;
      let d = closed ? at % length : Math.max(0, Math.min(length, at));
      if (d < 0) d += length;
      const fraction = d / length,
        position = fraction * segments,
        lower = Math.min(segments - 1, Math.floor(position)),
        t = position - lower;
      center.copy(path.getPointAt(fraction, center));
      tangent.copy(path.getTangentAt(fraction, tangent));
      if (!Number.isFinite(tangent.lengthSq()) || tangent.lengthSq() === 0)
        throw new RangeError("Undefined curve tangent at mesh sample.");
      tangent.normalize();
      normal.lerpVectors(frames.normals[lower], frames.normals[lower + 1], t);
      binormal.crossVectors(tangent, normal);
      if (binormal.lengthSq() < 1e-16)
        throw new RangeError(
          "Degenerate transported frame; increase curve sampling resolution.",
        );
      binormal.normalize();
      normal.crossVectors(binormal, tangent);
      if (!closed) center.addScaledVector(tangent, at - d);
    }

    function rotate(stream: Float32Array, index: number) {
      const a = stream[index],
        b = stream[index + 1],
        c = stream[index + 2];
      stream[index] = a * tangent.x + b * normal.x + c * binormal.x;
      stream[index + 1] = a * tangent.y + b * normal.y + c * binormal.y;
      stream[index + 2] = a * tangent.z + b * normal.z + c * binormal.z;
    }
    function bake(
      original: Float32Array,
      positions: Float32Array | undefined,
      normals: Float32Array | undefined,
      tangents?: Float32Array,
      tangentWidth = 4,
    ) {
      for (let i = 0; i < original.length; i += 3) {
        const x = original[i] - originX,
          y = original[i + 1],
          z = original[i + 2];
        frame(distance + (bend ? x : 0));
        if (positions) {
          const along = bend ? 0 : x;
          positions[i] =
            center.x + along * tangent.x + y * normal.x + z * binormal.x;
          positions[i + 1] =
            center.y + along * tangent.y + y * normal.y + z * binormal.y;
          positions[i + 2] =
            center.z + along * tangent.z + y * normal.z + z * binormal.z;
        }
        if (normals) rotate(normals, i);
        if (tangents) rotate(tangents, (i / 3) * tangentWidth);
      }
      if (
        (positions && !positions.every(Number.isFinite)) ||
        (normals && !normals.every(Number.isFinite)) ||
        (tangents && !tangents.every(Number.isFinite))
      )
        throw new RangeError(
          "Curve flow output exceeds finite float32 storage.",
        );
    }
    const output = source.clone();
    try {
      bake(source.positions, output.positions, output.normals, output.tangents);
      if (output.positions1 || output.normals1 || output.tangents1)
        bake(
          source.positions1 ?? source.positions,
          output.positions1,
          output.normals1,
          output.tangents1,
          3,
        );
      for (const target of output.extraMorphTargets ?? [])
        bake(
          target.positions,
          target.positions,
          target.normals,
          target.tangents,
          3,
        );
      output.markDirty();
      return output;
    } catch (error) {
      output.dispose();
      throw error;
    }
  }
}
