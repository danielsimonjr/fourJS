import {
  BufferGeometry as NativeGeometry,
  type WebglBufferUsage,
} from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh as NativeMesh } from "@fourjs/render";
import { clearNodeChildren, Group } from "@fourjs/scene";
import {
  threeInstanceHosts,
  threeInstanceSources,
} from "../three-instance-sources.js";
import { Color, MeshBasicMaterial } from "./basic.js";
import { BufferGeometry, InstancedBufferAttribute } from "./geometry.js";
import { instanceBounds, instanceOwners } from "./instance-batching.js";
import type { ResourceTables } from "./json-resources.js";
import { Box3, type Frustum, Matrix4, Sphere } from "./math.js";
import { Mesh } from "./mesh.js";
import { raycastMesh, type Intersection, type Raycaster } from "./raycaster.js";
import { MeshStandardMaterial, MeshPhysicalMaterial } from "./standard.js";

// Match the native Object JSON expansion limit and bound per-scene staging.
export const maxInstances = 100_000;
function checkCount(value: number, capacity = maxInstances) {
  if (!Number.isSafeInteger(value) || value < 0 || value > capacity)
    throw new RangeError("Invalid active instance count or capacity.");
}

function checkPose(m: Matrix4) {
  const e = m.elements;
  if (
    e[3] !== 0 ||
    e[7] !== 0 ||
    e[11] !== 0 ||
    e[15] !== 1 ||
    !e.every((v) => Number.isFinite(Math.fround(v)))
  )
    throw new RangeError("Expected a finite affine instance matrix.");
}

// Native attributes have at most four lanes. A host matrix record spans four
// such columns, packed contiguously for the renderer's instance planner.
class InstanceMatrices {
  readonly isInstancedBufferAttribute = true;
  readonly isBufferAttribute = true;
  readonly itemSize = 16;
  readonly meshPerAttribute = 1;
  readonly normalized = false;
  readonly gpuType = 1015;
  name = "";
  version = 0;
  usage: WebglBufferUsage = 35044;
  readonly array: Float32Array;
  constructor(
    readonly count: number,
    private readonly invalidate: () => void,
  ) {
    checkCount(count);
    this.array = new Float32Array(count * 16);
    const identity = new Matrix4();
    for (let i = 0; i < count; i++) identity.toArray(this.array, i * 16);
  }
  setUsage(usage: WebglBufferUsage) {
    // Keep the same usage validation as vertex and color streams.
    this.usage = new InstancedBufferAttribute(
      new Float32Array(),
      4,
      false,
      1,
      usage,
    ).usage;
    return this;
  }
  set(values: ArrayLike<number>, offset = 0) {
    this.array.set(values, offset);
    this.invalidate();
    return this;
  }
  set needsUpdate(value: boolean) {
    if (value) {
      this.version++;
      this.invalidate();
    }
  }
  toJSON() {
    return {
      itemSize: this.itemSize,
      type: "Float32Array",
      array: Array.from(this.array),
      normalized: false,
      name: this.name,
      usage: this.usage,
      gpuType: this.gpuType,
      meshPerAttribute: 1,
    };
  }
}

type Surface = MeshBasicMaterial | MeshStandardMaterial;

/**
 * Rigid instances with independently editable local poses and linear RGB tints.
 * The public graph retains a single Mesh. Native children share the source
 * buffers, so renderers can cull each pose and instance compatible runs.
 */
export class InstancedMesh<
  G extends BufferGeometry = BufferGeometry,
  M extends Surface = MeshBasicMaterial,
> extends Mesh<G, M> {
  readonly isInstancedMesh = true;
  override type = "InstancedMesh";
  instanceMatrix: InstanceMatrices;
  instanceColor: InstancedBufferAttribute<Float32Array> | null = null;
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  #count: number;
  readonly #root = new Group();
  readonly #drawSet = {};
  readonly #draws: NativeMesh<Material>[] = [];
  readonly #tints = new Map<string, Surface>();
  #source?: Surface;

  constructor(geometry?: G, material?: M, count = 0) {
    checkCount(count);
    super(geometry, material);
    this.instanceMatrix = new InstanceMatrices(count, () => this.#invalidate());
    this.#count = count;
    // Keep the Mesh native identity and authored child transforms. The host
    // itself must not contribute a phantom surface, shadow, or origin bound.
    this.native.geometry = new NativeGeometry({
      positions: new Float32Array(),
    });
    this.native.geometry.setDrawRange(0, 0);
    this.native.add(this.#root);
    threeInstanceHosts.add(this.#root);
    instanceBounds.set(this.native, () => this.syncResources());
  }

  get count() {
    return this.#count;
  }
  set count(value: number) {
    checkCount(value, this.instanceMatrix.count);
    this.#count = value;
    this.#invalidate();
  }
  #invalidate() {
    this.boundingBox = null;
    this.boundingSphere = null;
  }
  #checkIndex(index: number) {
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= this.instanceMatrix.count
    )
      throw new RangeError("Instance index outside the allocated capacity.");
  }
  setMatrixAt(index: number, matrix: Matrix4): void {
    this.#checkIndex(index);
    checkPose(matrix);
    matrix.toArray(this.instanceMatrix.array, index * 16);
    this.#invalidate();
  }
  getMatrixAt(index: number, matrix: Matrix4): void {
    this.#checkIndex(index);
    matrix.fromArray(this.instanceMatrix.array, index * 16);
  }
  setColorAt(index: number, color: Color): void {
    this.#checkIndex(index);
    if (!color.native.every((value) => Number.isFinite(Math.fround(value))))
      throw new RangeError("Expected finite instance color components.");
    const attribute = (this.instanceColor ??= new InstancedBufferAttribute(
      new Float32Array(3 * this.instanceMatrix.count).fill(1),
      3,
    ));
    attribute.setXYZ(index, color.r, color.g, color.b);
  }
  getColorAt(index: number, color: Color): void {
    this.#checkIndex(index);
    const a = this.instanceColor;
    if (a) color.setRGB(a.getX(index), a.getY(index), a.getZ(index));
    else color.setRGB(1, 1, 1);
  }

  computeBoundingBox(): void {
    const box = (this.boundingBox ??= new Box3()).makeEmpty();
    const source = this.geometry.native.computeBounds();
    const local = new Box3(),
      matrix = new Matrix4();
    for (let i = 0; i < this.count; i++) {
      this.getMatrixAt(i, matrix);
      checkPose(matrix);
      box.union(local.set(source.min, source.max).applyMatrix4(matrix));
    }
  }
  computeBoundingSphere(): void {
    const sphere = (this.boundingSphere ??= new Sphere()).makeEmpty();
    if (!this.geometry.native.vertexCount) return;
    if (!this.geometry.boundingSphere) this.geometry.computeBoundingSphere();
    const local = new Sphere(),
      matrix = new Matrix4();
    for (let i = 0; i < this.count; i++) {
      this.getMatrixAt(i, matrix);
      checkPose(matrix);
      sphere.union(
        local.copy(this.geometry.boundingSphere!).applyMatrix4(matrix),
      );
    }
  }
  override intersectsFrustum(frustum: Frustum): boolean {
    return this.count > 0 && frustum.intersectsObject(this);
  }

  #clearTints() {
    for (const tint of this.#tints.values()) tint.dispose();
    this.#tints.clear();
  }

  #sync(geometry: NativeGeometry): void {
    if (!(
      this.material instanceof MeshBasicMaterial ||
      this.material instanceof MeshStandardMaterial
    ))
      throw new TypeError(
        "Expected a basic, standard or physical instance material.",
      );
    const authored = this.geometry.native;
    if (
      Number.isFinite(authored.drawRange.instanceCount) &&
      authored.drawRange.instanceCount !== 1
    )
      throw new TypeError(
        "Use Mesh for custom geometry instances or let InstancedMesh control the instance count.",
      );
    if (authored.joints || authored.positions1 || authored.morphColors)
      throw new TypeError("InstancedMesh requires rigid geometry.");
    const count = this.count;
    const colors = this.instanceColor;
    if (
      colors &&
      (colors.itemSize !== 3 ||
        colors.meshPerAttribute !== 1 ||
        colors.count < count)
    )
      throw new RangeError("Invalid instance color stream.");
    if (this.#source !== this.material) {
      this.#clearTints();
      this.#source = this.material;
    }
    if (this.#draws.length > count) {
      // Bulk removal keeps clearing a large instance set linear.
      clearNodeChildren(this.#root);
      for (const removed of this.#draws.splice(count)) removed.dispose();
      for (const draw of this.#draws) this.#root.add(draw);
    }
    const base = this.material.native;
    this.native.material = base;
    const used = new Set<string>();
    const matrix = new Matrix4();
    for (let i = 0; i < count; i++) {
      this.getMatrixAt(i, matrix);
      checkPose(matrix);
      let surface: Material = base;
      if (colors) {
        const r = colors.getX(i),
          g = colors.getY(i),
          b = colors.getZ(i);
        if (r !== 1 || g !== 1 || b !== 1) {
          const key = r + "/" + g + "/" + b;
          let tint = this.#tints.get(key);
          if (!tint) {
            tint =
              this.material instanceof MeshPhysicalMaterial
                ? new MeshPhysicalMaterial()
                : this.material instanceof MeshStandardMaterial
                  ? new MeshStandardMaterial()
                  : new MeshBasicMaterial();
            this.#tints.set(key, tint);
          }
          if (!used.has(key)) {
            // Avoid multiplying arbitrary application metadata by the number
            // of colors, including non-cloneable callbacks on live materials.
            tint.setValues(this.material, false);
            const color = this.material.color;
            tint.color.setRGB(color.r * r, color.g * g, color.b * b);
            used.add(key);
          }
          surface = tint.native;
        }
      }
      let draw = this.#draws[i];
      if (!draw) {
        draw = new NativeMesh<Material>(geometry, surface);
        draw.transform.matrixAutoUpdate = false;
        threeInstanceSources.set(draw, { host: this.#root, index: i });
        instanceOwners.set(draw.transform.worldMatrix, this.#drawSet);
        this.#draws.push(draw);
        this.#root.add(draw);
      }
      if (draw.bindGeometry !== geometry) draw.geometry = geometry;
      draw.material = surface;
      draw.layers = this.native.layers;
      draw.renderOrder = this.renderOrder;
      draw.castShadow = this.castShadow;
      draw.receiveShadow = this.receiveShadow;
      draw.frustumCulled = this.frustumCulled;
      if (!matrix.equals(draw.transform.localMatrix))
        draw.transform.setLocalMatrix(matrix);
    }
    for (const [key, tint] of this.#tints) {
      if (used.has(key)) continue;
      tint.dispose();
      this.#tints.delete(key);
    }
  }
  override syncResources(): void {
    this.#sync(this.drawingGeometry(this.material.wireframe));
  }
  override raycast(raycaster: Raycaster, hits: Intersection[]): void {
    this.#sync(this.drawingGeometry(false));
    try {
      raycastMesh(this, raycaster, hits, this.#root);
    } finally {
      if (this.material.wireframe) this.syncResources();
    }
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ): void {
    super.writeResources(object, tables);
    object.count = this.count;
    object.instanceMatrix = this.instanceMatrix.toJSON();
    if (this.instanceColor) object.instanceColor = this.instanceColor.toJSON();
  }
  override copy(source: InstancedMesh<G, M>, recursive = true): this {
    const matrix = source.instanceMatrix;
    this.instanceMatrix = new InstanceMatrices(matrix.count, () =>
      this.#invalidate(),
    ).set(matrix.array);
    this.instanceMatrix.name = matrix.name;
    this.instanceMatrix.usage = matrix.usage;
    this.instanceColor = source.instanceColor?.clone() ?? null;
    this.count = source.count;
    this.boundingBox = source.boundingBox?.clone() ?? null;
    this.boundingSphere = source.boundingSphere?.clone() ?? null;
    return super.copy(source, recursive);
  }
  /** Drop native poses and generated tints. The authored geometry and material remain shared. */
  dispose(): void {
    clearNodeChildren(this.#root);
    for (const draw of this.#draws) draw.dispose();
    this.#draws.length = 0;
    this.#clearTints();
    this.native.geometry.dispose();
    this.native.dispose();
    this.dispatchEvent({ type: "dispose" });
  }
}
