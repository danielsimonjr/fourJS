import {
  boxGeometry,
  coneGeometry,
  torusGeometry,
  type BufferGeometry,
} from "@fourjs/geometry";
import {
  type Pickable,
  type PointerInput,
  type TransformAxis,
  type TransformControls,
  type TransformMode,
} from "@fourjs/input";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group, resolveWorldTransform } from "@fourjs/scene";

const up = /* @__PURE__ */ new Vector3(0, 1, 0);
const directions = { X: new Vector3(1, 0, 0), Y: up, Z: new Vector3(0, 0, 1) };
const colors: Record<TransformAxis, readonly [number, number, number, number]> =
  {
    X: [1, 0.12, 0.12, 1],
    Y: [0.12, 1, 0.12, 1],
    Z: [0.12, 0.35, 1, 1],
    XY: [1, 1, 0.12, 1],
    XZ: [1, 0.12, 1, 1],
    YZ: [0.12, 1, 1, 1],
    XYZ: [1, 1, 1, 1],
    E: [1, 0.85, 0.3, 1],
    XYZE: [0.8, 0.8, 0.8, 1],
  };
interface Handle {
  axis: TransformAxis;
  mesh: Mesh<UnlitMaterial>;
  pick: Pickable;
  unbind: () => void;
}
/** Visible and triangle-pickable handles for a TransformControls interaction. */
export class TransformGizmo extends Group {
  readonly #handles: Handle[] = [];
  readonly #pickables: Pickable[] = [];
  #mode: TransformMode | null = null;
  #disposed = false;
  readonly #matrix = new Matrix4();
  readonly #parentInverse = new Matrix4();
  readonly #position = new Vector3();
  readonly #rotation = new Quaternion();
  readonly #scale = new Vector3();
  readonly #eye = new Vector3();
  /** Creates handles sized as a fraction of the camera's visible half-height at the edited pivot. */
  constructor(
    readonly controls: TransformControls,
    readonly input: PointerInput,
    readonly size = 0.2,
  ) {
    super();
    if (!Number.isFinite(size) || size <= 0)
      throw new RangeError("Transform gizmo size must be positive and finite");
    this.transform.matrixAutoUpdate = false;
    this.update();
  }
  /** Current visible picking candidates. Supply these to PointerInput's pickables callback. */
  get pickables(): readonly Pickable[] {
    return this.#pickables;
  }
  #handle(axis: TransformAxis, geometry: BufferGeometry): Mesh<UnlitMaterial> {
    const mat = new UnlitMaterial({
      color: colors[axis],
      depthTest: false,
      depthWrite: false,
      side: "double",
    });
    const mesh = new Mesh(geometry, mat);
    mesh.name = axis;
    mesh.renderOrder = Number.MAX_SAFE_INTEGER;
    const bounds = geometry.computeBounds();
    const pick: Pickable = {
      node: mesh,
      boundsMin: bounds.min,
      boundsMax: bounds.max,
      triangles: {
        positions: geometry.positions,
        ...(geometry.indices && { indices: geometry.indices }),
      },
    };
    this.add(mesh);
    this.#handles.push({
      axis,
      mesh,
      pick,
      unbind: this.controls.bindHandle(this.input, mesh, axis),
    });
    return mesh;
  }
  #clear() {
    for (const h of this.#handles) {
      h.unbind();
      this.remove(h.mesh);
      h.mesh.geometry.dispose();
      h.mesh.material.dispose();
    }
    this.#handles.length = 0;
    this.#pickables.length = 0;
  }
  #rebuild(mode: TransformMode) {
    this.#clear();
    this.#mode = mode;
    for (const axis of ["X", "Y", "Z"] as const) {
      const dir = directions[axis];
      if (mode === "rotate") {
        this.#handle(
          axis,
          torusGeometry({ radius: 0.86, tubeRadius: 0.035 }),
        ).rotation.setFromUnitVectors(up, dir);
      } else {
        const shaft = this.#handle(
          axis,
          boxGeometry({ width: 0.045, height: 0.72, depth: 0.045 }),
        );
        shaft.position.copy(dir).multiplyScalar(0.49);
        shaft.rotation.setFromUnitVectors(up, dir);
        const tip = this.#handle(
          axis,
          mode === "translate"
            ? coneGeometry({ radius: 0.085, height: 0.21 })
            : boxGeometry({ width: 0.14, height: 0.14, depth: 0.14 }),
        );
        tip.position.copy(dir).multiplyScalar(0.9);
        tip.rotation.copy(shaft.rotation);
      }
    }
    if (mode === "rotate") {
      this.#handle("E", torusGeometry({ radius: 1.08, tubeRadius: 0.035 }));
      this.#handle(
        "XYZE",
        boxGeometry({ width: 0.2, height: 0.2, depth: 0.2 }),
      );
    } else {
      for (const axis of ["XY", "XZ", "YZ"] as const) {
        const h = this.#handle(
          axis,
          boxGeometry({
            width: axis.includes("X") ? 0.22 : 0.025,
            height: axis.includes("Y") ? 0.22 : 0.025,
            depth: axis.includes("Z") ? 0.22 : 0.025,
          }),
        );
        h.position.set(
          axis.includes("X") ? 0.28 : 0,
          axis.includes("Y") ? 0.28 : 0,
          axis.includes("Z") ? 0.28 : 0,
        );
      }
      this.#handle(
        "XYZ",
        boxGeometry({ width: 0.14, height: 0.14, depth: 0.14 }),
      );
    }
  }
  /** Updates handle size, orientation and available pick candidates after the camera or selection changes. */
  update(): this {
    this.#pickables.length = 0;
    const object = this.controls.object;
    this.visible = !!object && !this.#disposed;
    if (!object || this.#disposed) return this;
    const requested = this.controls.options.mode ?? "translate";
    const mode = this.controls.dragging && this.#mode ? this.#mode : requested;
    if (mode !== this.#mode) this.#rebuild(mode);
    const world = resolveWorldTransform(object);
    world.decompose(this.#position, this.#rotation, this.#scale);
    this.#position.copy(object.transform.pivot).applyMatrix4(world);
    if (mode !== "scale" && this.controls.options.space !== "local")
      this.#rotation.identity();
    else this.#rotation.normalize();
    const camera = this.controls.camera,
      cameraWorld = camera.getViewWorldMatrix(this.#matrix);
    const ortho = camera.projectionMatrix.elements[15] === 1;
    this.#eye
      .setFromMatrixPosition(cameraWorld)
      .sub(this.#position)
      .normalize();
    if (ortho) this.#eye.set(0, 0, 1).transformDirection(cameraWorld);
    const depth = -this.#scale
      .copy(this.#position)
      .applyMatrix4(cameraWorld.invert()).z;
    if (depth <= 0) {
      this.visible = false;
      return this;
    }
    this.#scale.setScalar(
      (this.size * (ortho ? 1 : depth)) /
        Math.abs(camera.projectionMatrix.elements[5]),
    );
    this.#matrix.compose(this.#position, this.#rotation, this.#scale);
    if (this.parent) {
      resolveWorldTransform(this.parent, this.#parentInverse);
      if (this.#parentInverse.determinantAffine() === 0) {
        this.visible = false;
        return this;
      }
      this.#matrix.premultiply(this.#parentInverse.invert());
    }
    this.transform.setLocalMatrix(this.#matrix);
    this.#eye.applyQuaternion(this.#rotation.invert());
    for (const handle of this.#handles) {
      const { axis, mesh } = handle;
      if (axis === "E") mesh.rotation.setFromUnitVectors(up, this.#eye);
      if (axis === "XYZE") mesh.position.copy(this.#eye).multiplyScalar(0.98);
      mesh.visible = true;
      if (mode !== "rotate") {
        if (axis === "X" || axis === "Y" || axis === "Z")
          mesh.visible = Math.abs(this.#eye.dot(directions[axis])) < 0.99;
        else if (axis === "XY" || axis === "XZ" || axis === "YZ")
          mesh.visible =
            Math.abs(
              this.#eye.dot(
                directions[axis === "XY" ? "Z" : axis === "XZ" ? "Y" : "X"],
              ),
            ) > 0.1;
      }
      mesh.visible = mesh.visible && this.controls.isAxisVisible(axis);
      if (mesh.visible) this.#pickables.push(handle.pick);
    }
    return this;
  }
  /** Unbinds handles, releases their resources, and removes the helper from its parent. */
  dispose(): void {
    this.#disposed = true;
    this.#clear();
    this.visible = false;
    this.parent?.remove(this);
  }
}
