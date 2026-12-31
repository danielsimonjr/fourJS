import type { BufferGeometry as NativeBufferGeometry } from "@fourjs/geometry";
import { Vector3 as NativeVector3 } from "@fourjs/math";
import { CurveFlow } from "../../../curve-flow.js";
import type { Curve } from "../../curves.js";
import { BufferGeometry } from "../../geometry.js";
import type { Material } from "../../material.js";
import type { Vector3 } from "../../math.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import { Group } from "../../object3d.js";

interface FlowCurveAdapter {
  readonly length: number;
  getPointAt(u: number, out?: NativeVector3): NativeVector3;
  getTangentAt(u: number, out?: NativeVector3): NativeVector3;
}

function adaptCurve(curve: Curve<Vector3>): FlowCurveAdapter {
  const length = curve.getLength();
  return {
    length,
    getPointAt(u: number, out = new NativeVector3()): NativeVector3 {
      const p = curve.getPointAt(u);
      return out.set(p.x, p.y, p.z);
    },
    getTangentAt(u: number, out = new NativeVector3()): NativeVector3 {
      const t = curve.getTangentAt(u);
      return out.set(t.x, t.y, t.z);
    },
  };
}

/** Deforms a compatibility {@link Mesh} along a 3D curve using native {@link CurveFlow}. */
export class Flow {
  readonly object3D: Mesh<BufferGeometry, MeshSurface>;
  readonly #source: NativeBufferGeometry;
  readonly #flows = new Map<number, CurveFlow>();
  readonly #lengths = new Map<number, number>();
  #activeCurve = 0;
  #fraction = 0;

  constructor(mesh: Mesh<BufferGeometry, MeshSurface>, _numberOfCurves = 1) {
    this.#source = mesh.geometry.native.clone();
    const clonedGeo = new BufferGeometry(this.#source.clone());
    this.object3D = new Mesh(clonedGeo, mesh.material);
  }

  /** Register or update the curve at `index` and refresh the deformed mesh. */
  updateCurve(index: number, curve: Curve<Vector3>, segments = 64): void {
    const adapted = adaptCurve(curve);
    this.#flows.set(index, new CurveFlow(adapted, segments));
    this.#lengths.set(index, adapted.length);
    if (index === this.#activeCurve) this.#apply();
  }

  /** Advance the mesh along the active curve by normalized fraction `value` (`0..1`). */
  moveAlongCurve(value: number): void {
    this.#fraction += value;
    this.#apply();
  }

  #apply(): void {
    const flow = this.#flows.get(this.#activeCurve);
    const length = this.#lengths.get(this.#activeCurve) ?? 0;
    if (!flow || length <= 0) return;
    const deformed = flow.deform(this.#source, {
      distance: this.#fraction * length,
    });
    const pos = this.object3D.geometry.attributes.position;
    if (pos && deformed.positions.length === pos.array.length) {
      (pos.array as Float32Array).set(deformed.positions);
      pos.needsUpdate = true;
    }
    const nrm = this.object3D.geometry.attributes.normal;
    if (
      nrm &&
      deformed.normals &&
      deformed.normals.length === nrm.array.length
    ) {
      (nrm.array as Float32Array).set(deformed.normals);
      nrm.needsUpdate = true;
    }
    deformed.dispose();
  }

  /** Release the retained source geometry snapshot. */
  dispose(): void {
    this.#source.dispose();
    this.object3D.geometry.dispose();
  }
}

/** Manages multiple independently positioned curve-deformed meshes in a shared {@link Group}. */
export class InstancedFlow {
  readonly object3D = new Group();
  readonly #items: {
    readonly mesh: Mesh<BufferGeometry, MeshSurface>;
    curveIndex: number;
    fraction: number;
  }[] = [];
  readonly #source: NativeBufferGeometry;
  readonly #flows = new Map<number, CurveFlow>();
  readonly #lengths = new Map<number, number>();

  constructor(
    count: number,
    _curveCount: number,
    geometry: BufferGeometry,
    material: Material,
  ) {
    this.#source = geometry.native.clone();
    for (let i = 0; i < count; i++) {
      const mesh = new Mesh<BufferGeometry, MeshSurface>(
        new BufferGeometry(this.#source.clone()),
        material,
      );
      this.#items.push({ mesh, curveIndex: 0, fraction: 0 });
      this.object3D.add(mesh);
    }
  }

  /** Register or update the curve at `index` and refresh assigned instances. */
  updateCurve(index: number, curve: Curve<Vector3>, segments = 64): void {
    const adapted = adaptCurve(curve);
    this.#flows.set(index, new CurveFlow(adapted, segments));
    this.#lengths.set(index, adapted.length);
    for (let i = 0; i < this.#items.length; i++) {
      if (this.#items[i].curveIndex === index) this.#applyItem(i);
    }
  }

  /** Assign instance `index` to curve slot `curveIndex`. */
  setCurve(index: number, curveIndex: number): void {
    const item = this.#items[index];
    if (!item) return;
    item.curveIndex = curveIndex;
    this.#applyItem(index);
  }

  /** Advance instance `index` along its assigned curve by normalized fraction `value`. */
  moveIndividualAlongCurve(index: number, value: number): void {
    const item = this.#items[index];
    if (!item) return;
    item.fraction += value;
    this.#applyItem(index);
  }

  /** Advance all instances along their assigned curves by normalized fraction `value`. */
  moveAlongCurve(value: number): void {
    for (let i = 0; i < this.#items.length; i++) {
      this.moveIndividualAlongCurve(i, value);
    }
  }

  #applyItem(index: number): void {
    const item = this.#items[index];
    const flow = this.#flows.get(item.curveIndex);
    const length = this.#lengths.get(item.curveIndex) ?? 0;
    if (!flow || length <= 0) return;
    const deformed = flow.deform(this.#source, {
      distance: item.fraction * length,
    });
    const pos = item.mesh.geometry.attributes.position;
    if (pos && deformed.positions.length === pos.array.length) {
      (pos.array as Float32Array).set(deformed.positions);
      pos.needsUpdate = true;
    }
    deformed.dispose();
  }

  /** Release retained geometry snapshots and instance meshes. */
  dispose(): void {
    this.#source.dispose();
    for (const item of this.#items) {
      item.mesh.geometry.dispose();
      item.mesh.dispose();
    }
  }
}
