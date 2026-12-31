import type { Vector3 as NativeVector3 } from "@fourjs/math";
import { CurveFlow } from "../../../curve-flow.js";
import type { Curve } from "../../curves.js";
import { BufferGeometry } from "../../geometry.js";
import { Vector3 } from "../../math.js";
import { Mesh, type MeshSurface } from "../../mesh.js";

/** Curve-deformed mesh controller compatible with `three/addons/modifiers/CurveModifierGPU.js`. */
export class Flow<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshSurface,
> {
  /** Cloned mesh whose geometry is deformed along the active curve. */
  readonly object3D: Mesh<BufferGeometry, M>;
  /** Registered curves indexed from `0` to `numberOfCurves - 1`. */
  readonly curveArray: Array<Curve<Vector3> | undefined>;
  /** Arc lengths of each registered curve. */
  readonly curveLengthArray: number[];
  readonly #source: BufferGeometry;
  readonly #flows: Array<CurveFlow | undefined>;
  readonly #activeIndex = 0;
  #pathOffset = 0;
  #segments = 64;

  constructor(mesh: Mesh<G, M>, numberOfCurves = 1) {
    const count = Math.max(1, Math.floor(numberOfCurves));
    this.#source = mesh.geometry;
    this.object3D = mesh.clone();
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
    const temp = new Vector3();
    const flowPath = {
      length,
      getPointAt(u: number, out?: NativeVector3): NativeVector3 {
        curve.getPointAt(u, temp);
        return out ? out.set(temp.x, temp.y, temp.z) : temp.clone();
      },
      getTangentAt(u: number, out?: NativeVector3): NativeVector3 {
        curve.getTangentAt(u, temp);
        return out ? out.set(temp.x, temp.y, temp.z) : temp.clone();
      },
    };
    this.#flows[index] = new CurveFlow(flowPath, this.#segments, false);
    if (index === this.#activeIndex) {
      this.#apply();
    }
  }

  /** Advances the mesh along the active curve by a normalized fraction `amount`. */
  moveAlongCurve(amount: number): void {
    this.#pathOffset += amount;
    this.#apply();
  }

  /** Releases internal deformed geometry created by this flow instance. */
  dispose(): void {
    if (this.object3D.geometry !== this.#source) {
      this.object3D.geometry.dispose();
    }
  }

  #apply(): void {
    const flow = this.#flows[this.#activeIndex];
    const length = this.curveLengthArray[this.#activeIndex];
    if (!flow || length <= 0) return;
    const deformed = flow.deform(this.#source.native, {
      distance: this.#pathOffset * length,
      originX: 0,
      bend: true,
    });
    const prev = this.object3D.geometry;
    this.object3D.geometry = new BufferGeometry(deformed);
    this.object3D.syncResources();
    if (prev !== this.#source) {
      prev.dispose();
    }
  }
}
