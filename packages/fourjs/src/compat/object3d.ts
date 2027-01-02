import {
  resourceTables,
  libraries,
  reference,
  type ResourceTables,
} from "./json-resources.js";
import type { Texture } from "./texture.js";
import type { Color } from "./basic.js";
import type { Fog, FogExp2 } from "./fog.js";
import {
  Camera,
  Group as NativeGroup,
  Scene as NativeScene,
  Node,
  applyNodeMatrix4,
  getNodeWorldPosition,
  getNodeWorldQuaternion,
  getNodeWorldScale,
  localToWorld,
  worldToLocal,
  resolveWorldTransform,
  rotateNodeOnAxis,
  translateNodeOnAxis,
} from "@fourjs/scene";
import type { Vector3 as NativeVector } from "@fourjs/math";
import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "./math.js";
import { EventDispatcher, Layers } from "./events.js";

class PlainNode extends Node {}
const owners = /* @__PURE__ */ new WeakMap<Node, Object3D>();
let nextId = 0;
const X = /* @__PURE__ */ new Vector3(1, 0, 0),
  Y = /* @__PURE__ */ new Vector3(0, 1, 0),
  Z = /* @__PURE__ */ new Vector3(0, 0, 1);

// Component assignment in Three is live. Native transform mutators already
// invalidate matrices, but native scalar writes require explicit invalidation.
function vectorView(source: NativeVector, dirty?: () => void): Vector3 {
  const view = new Vector3();
  for (const key of ["x", "y", "z"] as const) {
    Object.defineProperty(view, key, {
      enumerable: true,
      get: () => source[key],
      set(value: number) {
        source[key] = value;
        dirty?.();
      },
    });
  }
  return view;
}

function watch<T extends object>(
  object: T,
  keys: readonly (keyof T)[],
  changed: () => void,
): void {
  for (const key of keys) {
    let value = object[key];
    Object.defineProperty(object, key, {
      enumerable: true,
      get: () => value,
      set(next: T[keyof T]) {
        value = next;
        changed();
      },
    });
  }
}

function bindAngles(node: Node): Euler {
  const angles = new Euler().setFromQuaternion(node.rotation);
  let updating = false;
  watch(angles, ["x", "y", "z", "order"], () => {
    if (updating) return;
    updating = true;
    try {
      node.rotation.setFromEuler(angles);
    } finally {
      updating = false;
    }
  });
  watch(node.rotation, ["x", "y", "z", "w"], () => {
    if (updating) return;
    updating = true;
    try {
      angles.setFromQuaternion(node.rotation);
      node.transform.markDirty();
    } finally {
      updating = false;
    }
  });
  return angles;
}

/** A Three-shaped facade over a single native node and its transform. */
export class Object3D extends EventDispatcher {
  static DEFAULT_UP = new Vector3(0, 1, 0);
  static DEFAULT_MATRIX_AUTO_UPDATE = true;
  static DEFAULT_MATRIX_WORLD_AUTO_UPDATE = true;
  readonly isObject3D = true;
  readonly id = nextId++;
  uuid = MathUtils.generateUUID();
  type = "Object3D";
  readonly position: Vector3;
  readonly scale: Vector3;
  readonly rotation: Euler;
  readonly quaternion: Quaternion;
  readonly up: Vector3;
  readonly layers: Layers;
  matrixWorldNeedsUpdate = false;
  castShadow = false;
  receiveShadow = false;
  frustumCulled = true;
  renderOrder = 0;
  static = false;
  animations: unknown[] = [];
  #pivot: Vector3 | null = null;

  constructor(readonly native: Node = new PlainNode()) {
    super();
    if (owners.has(native))
      throw new Error("This node already has an Object3D facade.");
    owners.set(native, this);
    const dirty = () => native.transform.markDirty();
    this.position = vectorView(native.position, dirty);
    this.scale = vectorView(native.scale, dirty);
    this.up = vectorView(native.up).copy(Object3D.DEFAULT_UP);
    this.quaternion = new Quaternion();
    for (const key of ["x", "y", "z", "w"] as const) {
      Object.defineProperty(this.quaternion, key, {
        enumerable: true,
        get: () => native.rotation[key],
        set(value: number) {
          native.rotation[key] = value;
        },
      });
    }
    this.rotation = bindAngles(native);
    this.layers = new Layers(native);
    this.matrixAutoUpdate = Object3D.DEFAULT_MATRIX_AUTO_UPDATE;
    this.matrixWorldAutoUpdate = Object3D.DEFAULT_MATRIX_WORLD_AUTO_UPDATE;
  }
  get name() {
    return this.native.name;
  }
  set name(value: string) {
    this.native.name = value;
  }
  get visible() {
    return this.native.visible;
  }
  set visible(value: boolean) {
    this.native.visible = value;
  }
  get userData() {
    return this.native.metadata;
  }
  set userData(value: Record<string, unknown>) {
    this.native.metadata = value;
  }
  get pivot() {
    return this.#pivot;
  }
  set pivot(value: Vector3 | null) {
    this.#pivot = value;
    if (value) this.native.transform.pivot.copy(value);
    else this.native.transform.pivot.set(0, 0, 0);
  }
  get matrix() {
    return this.native.transform.localMatrix;
  }
  get matrixWorld() {
    return this.native.transform.worldMatrix;
  }
  get matrixAutoUpdate() {
    return this.native.transform.matrixAutoUpdate;
  }
  set matrixAutoUpdate(value: boolean) {
    this.native.transform.matrixAutoUpdate = value;
  }
  get matrixWorldAutoUpdate() {
    return this.native.transform.matrixWorldAutoUpdate;
  }
  set matrixWorldAutoUpdate(value: boolean) {
    this.native.transform.matrixWorldAutoUpdate = value;
  }
  get parent(): Object3D | null {
    return this.native.parent ? (owners.get(this.native.parent) ?? null) : null;
  }
  get children(): Object3D[] {
    const children: Object3D[] = [];
    for (const child of this.native.children) {
      const view = owners.get(child);
      if (view) children.push(view);
    }
    return children;
  }
  applyMatrix4(matrix: Matrix4): void {
    applyNodeMatrix4(this.native, matrix);
  }
  applyQuaternion(q: Quaternion): this {
    this.quaternion.premultiply(q);
    return this;
  }
  setRotationFromAxisAngle(axis: NativeVector, angle: number): void {
    this.quaternion.setFromAxisAngle(axis, angle);
  }
  setRotationFromEuler(euler: Euler): void {
    this.quaternion.setFromEuler(euler);
  }
  setRotationFromMatrix(m: Matrix4): void {
    this.quaternion.setFromRotationMatrix(m);
  }
  setRotationFromQuaternion(q: Quaternion): void {
    this.quaternion.copy(q);
  }
  rotateOnAxis(axis: NativeVector, angle: number): this {
    rotateNodeOnAxis(this.native, axis, angle);
    return this;
  }
  rotateOnWorldAxis(axis: NativeVector, angle: number): this {
    rotateNodeOnAxis(this.native, axis, angle, "parent");
    return this;
  }
  rotateX(angle: number): this {
    return this.rotateOnAxis(X, angle);
  }
  rotateY(angle: number): this {
    return this.rotateOnAxis(Y, angle);
  }
  rotateZ(angle: number): this {
    return this.rotateOnAxis(Z, angle);
  }
  translateOnAxis(axis: NativeVector, distance: number): this {
    translateNodeOnAxis(this.native, axis, distance);
    return this;
  }
  translateX(distance: number): this {
    return this.translateOnAxis(X, distance);
  }
  translateY(distance: number): this {
    return this.translateOnAxis(Y, distance);
  }
  translateZ(distance: number): this {
    return this.translateOnAxis(Z, distance);
  }
  localToWorld<T extends NativeVector>(v: T): T {
    localToWorld(this.native, v);
    return v;
  }
  worldToLocal<T extends NativeVector>(v: T): T {
    worldToLocal(this.native, v);
    return v;
  }
  lookAt(target: NativeVector): void;
  lookAt(x: number, y: number, z: number): void;
  lookAt(x: NativeVector | number, y?: number, z?: number): void {
    const target = typeof x === "number" ? new Vector3(x, y, z) : x;
    const eye = this.getWorldPosition(new Vector3());
    const aim = new Matrix4();
    if (this.native instanceof Camera || ("isLight" in this && this.isLight))
      aim.lookAt(eye, target, this.up);
    else aim.lookAt(target, eye, this.up);
    this.quaternion.setFromRotationMatrix(aim);
    if (this.parent) {
      const rotation = new Matrix4().extractRotation(this.parent.matrixWorld);
      this.quaternion.premultiply(
        new Quaternion().setFromRotationMatrix(rotation).invert(),
      );
    }
  }
  add(...children: Object3D[]): this {
    for (const child of children) {
      if (child === this) continue;
      child.removeFromParent();
      if (child.parent) continue;
      this.native.add(child.native);
      child.dispatchEvent({ type: "added" });
      this.dispatchEvent({ type: "childadded", child });
    }
    return this;
  }
  remove(...children: Object3D[]): this {
    for (const child of children) {
      if (child.parent !== this) continue;
      this.native.remove(child.native);
      child.dispatchEvent({ type: "removed" });
      this.dispatchEvent({ type: "childremoved", child });
    }
    return this;
  }
  removeFromParent(): this {
    this.parent?.remove(this);
    return this;
  }
  clear(): this {
    return this.remove(...this.children);
  }
  attach(child: Object3D): this {
    const delta = resolveWorldTransform(this.native).clone().invert();
    if (child.parent)
      delta.multiply(resolveWorldTransform(child.parent.native));
    child.applyMatrix4(delta);
    this.add(child);
    child.updateWorldMatrix(false, true);
    return this;
  }
  getObjectById(id: number) {
    return this.getObjectByProperty("id", id);
  }
  getObjectByName(name: string) {
    return this.getObjectByProperty("name", name);
  }
  getObjectByProperty(name: string, value: unknown): Object3D | undefined {
    if (Reflect.get(this, name) === value) return this;
    for (const child of this.children) {
      const found = child.getObjectByProperty(name, value);
      if (found) return found;
    }
    return undefined;
  }
  getObjectsByProperty(
    name: string,
    value: unknown,
    result: Object3D[] = [],
  ): Object3D[] {
    this.traverse((node) => {
      if (Reflect.get(node, name) === value) result.push(node);
    });
    return result;
  }
  getWorldPosition<T extends NativeVector>(out: T): T {
    getNodeWorldPosition(this.native, out);
    return out;
  }
  getWorldQuaternion<T extends Quaternion>(out: T): T {
    getNodeWorldQuaternion(this.native, out);
    return out;
  }
  getWorldScale<T extends NativeVector>(out: T): T {
    getNodeWorldScale(this.native, out);
    return out;
  }
  getWorldDirection<T extends NativeVector>(out: T): T {
    this.native.getWorldDirection(out);
    if (!(this.native instanceof Camera)) out.negate();
    return out;
  }
  traverse(callback: (node: Object3D) => void): void {
    this.native.traverse((node) => {
      const view = owners.get(node);
      if (view) callback(view);
    });
  }
  traverseVisible(callback: (node: Object3D) => void): void {
    if (!this.visible) return;
    callback(this);
    for (const child of this.children) child.traverseVisible(callback);
  }
  traverseAncestors(callback: (node: Object3D) => void): void {
    for (let ancestor = this.parent; ancestor; ancestor = ancestor.parent)
      callback(ancestor);
  }
  updateMatrix(): void {
    const t = this.native.transform;
    if (this.pivot) t.pivot.copy(this.pivot);
    t.localMatrix.compose(t.position, t.rotation, t.scale, t.pivot);
    t.markDirty();
    this.matrixWorldNeedsUpdate = true;
  }
  updateMatrixWorld(force = false): void {
    this.updateWorldMatrix(false, true, force);
  }
  updateWorldMatrix(
    updateParents: boolean,
    updateChildren: boolean,
    force = false,
  ): void {
    if (updateParents) this.parent?.updateWorldMatrix(true, false, force);
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.matrixWorldNeedsUpdate || force) {
      this.native.transform.markDirty();
      resolveWorldTransform(this.native);
      this.matrixWorldNeedsUpdate = false;
      force = true;
    }
    if (updateChildren)
      for (const child of this.children)
        child.updateWorldMatrix(false, true, force);
  }
  copy(source: Object3D, recursive = true): this {
    this.name = source.name;
    this.up.copy(source.up);
    this.position.copy(source.position);
    this.rotation.order = source.rotation.order;
    this.quaternion.copy(source.quaternion);
    this.scale.copy(source.scale);
    this.pivot = source.pivot?.clone() ?? null;
    this.matrix.copy(source.matrix);
    this.matrixWorld.copy(source.matrixWorld);
    this.matrixAutoUpdate = source.matrixAutoUpdate;
    this.matrixWorldAutoUpdate = source.matrixWorldAutoUpdate;
    this.matrixWorldNeedsUpdate = source.matrixWorldNeedsUpdate;
    this.layers.mask = source.layers.mask;
    this.visible = source.visible;
    this.castShadow = source.castShadow;
    this.receiveShadow = source.receiveShadow;
    this.frustumCulled = source.frustumCulled;
    this.renderOrder = source.renderOrder;
    this.static = source.static;
    this.animations = source.animations.slice();
    this.userData = JSON.parse(JSON.stringify(source.userData)) as Record<
      string,
      unknown
    >;
    if (recursive) for (const child of source.children) this.add(child.clone());
    return this;
  }
  clone(recursive = true): this {
    const Constructor = this.constructor as new () => this;
    return new Constructor().copy(this, recursive);
  }
  /** Base nodes do not contribute geometry to a ray test or restrict the frustum. */
  raycast(_raycaster: unknown, _intersections: unknown[]): void {}
  intersectsFrustum(_frustum: unknown): boolean {
    return true;
  }
  onBeforeRender(..._args: unknown[]): void {}
  onAfterRender(..._args: unknown[]): void {}
  onBeforeShadow(..._args: unknown[]): void {}
  onAfterShadow(..._args: unknown[]): void {}
  /** Subclasses register their own assets before descendants are visited. */
  protected writeResources(
    _object: Record<string, unknown>,
    _tables: ResourceTables,
  ): void {}
  /** Collect referenced resources once per document, including JSON.stringify roots. */
  toJSON(meta?: unknown) {
    const tables = resourceTables(meta);
    const root = meta === undefined || typeof meta === "string";
    const object: Record<string, unknown> = {
      uuid: this.uuid,
      type: this.type,
      name: this.name,
      castShadow: this.castShadow,
      receiveShadow: this.receiveShadow,
      visible: this.visible,
      frustumCulled: this.frustumCulled,
      renderOrder: this.renderOrder,
      static: this.static,
      matrixAutoUpdate: this.matrixAutoUpdate,
      layers: this.layers.mask,
      matrix: this.matrix.toArray(),
      up: this.up.toArray(),
    };
    if (Object.keys(this.userData).length) object.userData = this.userData;
    if (this.pivot) object.pivot = this.pivot.toArray();
    this.writeResources(object, tables);
    const children = this.children;
    if (children.length)
      object.children = children.map(
        (child): Record<string, unknown> => child.toJSON(tables).object,
      );
    if (this.animations.length)
      object.animations = this.animations.map((clip) =>
        reference(tables, "animations", clip),
      );
    return {
      ...(root
        ? {
            ...libraries(tables),
            metadata: {
              version: 4.7,
              type: "Object",
              generator: "Object3D.toJSON",
            },
          }
        : {}),
      object,
    };
  }
  dispose(): void {
    this.dispatchEvent({ type: "dispose" });
  }
}

/** Transform shared by a set of children. */
export class Group extends Object3D {
  readonly isGroup = true;
  override type = "Group";
  constructor(native: NativeGroup = new NativeGroup()) {
    super(native);
  }
}
/** Root node borrowing background and lighting textures independently. */
export class Scene extends Object3D {
  readonly isScene = true;
  override type = "Scene";
  declare readonly native: NativeScene;
  background: Color | Texture | null = null;
  environment: Texture | null = null;
  fog: Fog | FogExp2 | null = null;
  backgroundBlurriness = 0;
  backgroundIntensity = 1;
  backgroundRotation = new Euler();
  environmentIntensity = 1;
  environmentRotation = new Euler();
  constructor() {
    super(new NativeScene());
  }
  override copy(source: Scene, recursive = true): this {
    super.copy(source, recursive);
    this.background =
      source.background && "isTexture" in source.background
        ? source.background
        : (source.background?.clone() ?? null);
    this.environment = source.environment;
    this.fog = source.fog?.clone() ?? null;
    this.backgroundBlurriness = source.backgroundBlurriness;
    this.backgroundIntensity = source.backgroundIntensity;
    this.backgroundRotation.copy(source.backgroundRotation);
    this.environmentIntensity = source.environmentIntensity;
    this.environmentRotation.copy(source.environmentRotation);
    return this;
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ) {
    if (this.background)
      object.background =
        "isTexture" in this.background
          ? reference(tables, "textures", this.background)
          : this.background.toJSON();
    if (this.environment)
      object.environment = reference(tables, "textures", this.environment);
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    if (this.fog) data.object.fog = this.fog.toJSON();
    Object.assign(data.object, {
      backgroundBlurriness: this.backgroundBlurriness,
      backgroundIntensity: this.backgroundIntensity,
      backgroundRotation: this.backgroundRotation.toArray(),
      environmentIntensity: this.environmentIntensity,
      environmentRotation: this.environmentRotation.toArray(),
    });
    return data;
  }
}
