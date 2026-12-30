import { reference, type ResourceTables } from "./json-resources.js";
import { raycastMesh, type Raycaster, type Intersection } from "./raycaster.js";
import { Mesh as NativeMesh } from "@fourjs/render";
import type { Material } from "@fourjs/materials";
import { BufferGeometry } from "./geometry.js";
import { MeshBasicMaterial } from "./basic.js";
import { Object3D } from "./object3d.js";
import type { Vector3 } from "@fourjs/math";

/** A native-backed material supported by the opt-in Mesh adapter. */
export interface MeshSurface {
  readonly native: Material;
  readonly visible: boolean;
  readonly wireframe: boolean;
}

// BufferGeometry can now retain non-triangle streams for lines and points.
// Keep malformed triangle streams out of surface draws, including edits.
function drawGeometry(geometry: BufferGeometry) {
  const source = geometry.native;
  if (source.mode === "points" && geometry.authoredMode !== "points")
    throw new RangeError(
      "Mesh needs complete triangles. Use Points for point data.",
    );
  return source;
}

/** A triangle mesh sharing geometry and material resources with its copies. */
export class Mesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshBasicMaterial,
> extends Object3D {
  readonly isMesh = true;
  override type = "Mesh";
  declare readonly native: NativeMesh<Material>;
  constructor(
    public geometry: G = new BufferGeometry() as G,
    public material: M = new MeshBasicMaterial() as MeshSurface as M,
  ) {
    super(new NativeMesh<Material>(drawGeometry(geometry), material.native));
  }
  protected drawingGeometry(wireframe: boolean) {
    const source = drawGeometry(this.geometry);
    return wireframe ? this.geometry.wireframe() : source;
  }
  /** Refresh replaceable resources and draw flags before handing off to the native renderer. */
  syncResources() {
    const g = this.drawingGeometry(this.material.wireframe);
    if (this.native.bindGeometry !== g) this.native.geometry = g;
    this.native.material = this.material.native;
    this.native.frustumCulled = this.frustumCulled;
    this.native.castShadow = this.castShadow;
    this.native.receiveShadow = this.receiveShadow;
    this.native.renderOrder = this.renderOrder;
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ): void {
    object.geometry = reference(tables, "geometries", this.geometry);
    object.material = reference(tables, "materials", this.material);
  }
  override raycast(raycaster: Raycaster, hits: Intersection[]) {
    raycastMesh(this, raycaster, hits);
  }
  getVertexPosition<T extends Vector3>(index: number, target: T): T {
    const a = this.geometry.getAttribute("position");
    target.set(a.getX(index), a.getY(index), a.getZ(index));
    return target;
  }
  override copy(source: Mesh<G, M>, recursive = true): this {
    super.copy(source, recursive);
    this.geometry = source.geometry;
    this.material = source.material;
    this.syncResources();
    return this;
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new (
      geometry: G,
      material: M,
    ) => this;
    return new Constructor(this.geometry, this.material).copy(this, recursive);
  }
}
