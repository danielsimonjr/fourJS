import {
  transformGeometry,
  type BufferGeometry as NativeGeometry,
} from "@fourjs/geometry";
import { Matrix4, type Vector3 as NativeVector3 } from "@fourjs/math";
import { CurveFlow } from "../../../curve-flow.js";
import type { Curve } from "../../curves.js";
import { BufferGeometry } from "../../geometry.js";
import { Vector3 } from "../../math.js";
import { Mesh, type MeshSurface } from "../../mesh.js";

const streams = [
  "positions",
  "normals",
  "tangents",
  "positions1",
  "normals1",
  "tangents1",
] as const;

const morphStreams = ["positions", "normals", "tangents"] as const;

/** One mesh of the cloned hierarchy. */
interface FlowPart {
  readonly mesh: Mesh<BufferGeometry, MeshSurface>;
  /** Undeformed geometry in the space of the root mesh. */
  readonly source: NativeGeometry;
  /** Maps the space of the root mesh to the space of this mesh. */
  readonly toLocal: Matrix4;
  /** Deformed geometry, which every later move reuses. */
  output?: BufferGeometry;
}

/** Curve-deformed mesh controller compatible with `three/addons/modifiers/CurveModifierGPU.js`. */
export class Flow<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshSurface,
> {
  /** Clone of the mesh and its children, deformed along the active curve. */
  readonly object3D: Mesh<BufferGeometry, M>;
  /** Registered curves indexed from `0` to `numberOfCurves - 1`. */
  readonly curveArray: Array<Curve<Vector3> | undefined>;
  /** Arc lengths of each registered curve. */
  readonly curveLengthArray: number[];
  readonly #parts: FlowPart[] = [];
  readonly #flows: Array<CurveFlow | undefined>;
  readonly #activeIndex = 0;
  #pathOffset = 0;
  #segments = 64;

  constructor(mesh: Mesh<G, M>, numberOfCurves = 1) {
    const count = Math.max(1, Math.floor(numberOfCurves));
    this.object3D = mesh.clone();
    this.object3D.updateMatrixWorld(true);
    const toRoot = new Matrix4()
      .fromArray(this.object3D.matrixWorld.elements)
      .invert();
    this.object3D.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      const part = child as Mesh<BufferGeometry, MeshSurface>;
      const local = new Matrix4()
        .fromArray(part.matrixWorld.elements)
        .premultiply(toRoot);
      this.#parts.push({
        mesh: part,
        source: transformGeometry(part.geometry.native, local),
        toLocal: local.invert(),
      });
    });
    this.curveArray = new Array<Curve<Vector3> | undefined>(count);
    this.curveLengthArray = new Array<number>(count).fill(0);
    this.#flows = new Array<CurveFlow | undefined>(count);
  }

  /** Updates the curve at `index` and re-bakes deformed geometry if it is the active curve. */
  updateCurve(index: number, curve: Curve<Vector3>): void {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.curveArray.length
    ) {
      throw new RangeError(
        `Curve index ${index} out of range [0, ${this.curveArray.length - 1}].`,
      );
    }
    const length = curve.getLength();
    this.curveArray[index] = curve;
    this.curveLengthArray[index] = length;
    // A custom curve can return a new vector and leave the target unchanged.
    const scratch = new Vector3();
    const copy = (from: Vector3, out?: NativeVector3): NativeVector3 =>
      out ? out.set(from.x, from.y, from.z) : from.clone();
    const flowPath = {
      length,
      getPointAt: (u: number, out?: NativeVector3) =>
        copy(curve.getPointAt(u, scratch), out),
      getTangentAt: (u: number, out?: NativeVector3) =>
        copy(curve.getTangentAt(u, scratch), out),
    };
    const closed = "closed" in curve && curve.closed === true;
    this.#flows[index] = new CurveFlow(flowPath, this.#segments, closed);
    if (index === this.#activeIndex) {
      this.#apply();
    }
  }

  /**
   * Advances the mesh along the active curve by a normalized fraction `amount`.
   * The offset wraps, so an amount of 1 returns the mesh to its start. On an open
   * curve the part of the mesh past an end continues along the end tangent.
   */
  moveAlongCurve(amount: number): void {
    this.#pathOffset += amount;
    this.#apply();
  }

  /** Releases the deformed geometries that this flow created. */
  dispose(): void {
    for (const part of this.#parts) {
      part.output?.dispose();
      part.source.dispose();
    }
    this.#parts.length = 0;
  }

  #apply(): void {
    const flow = this.#flows[this.#activeIndex];
    const length = this.curveLengthArray[this.#activeIndex];
    if (!flow || length <= 0) return;
    const offset = this.#pathOffset - Math.floor(this.#pathOffset);
    for (const part of this.#parts) {
      const bent = flow.deform(part.source, {
        distance: offset * length,
        originX: 0,
        bend: true,
      });
      const local = transformGeometry(bent, part.toLocal);
      bent.dispose();
      if (part.output) {
        // Reuse the drawn geometry, so a move uploads to the same buffers.
        const target = part.output.native;
        for (const key of streams) target[key]?.set(local[key]!);
        target.extraMorphTargets?.forEach((morph, i) => {
          const from = local.extraMorphTargets![i];
          for (const key of morphStreams) morph[key]?.set(from[key]!);
        });
        target.markDirty();
        local.dispose();
      } else {
        part.output = new BufferGeometry(local);
        part.mesh.geometry = part.output;
        part.mesh.syncResources();
      }
    }
  }
}
