import type { HullOutlineMaterial, Material } from "@fourjs/materials";
import type { Matrix4 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";

/** Attaches a back-face silhouette to a mesh. Accepts one shared ink or per-group inks.
 * Geometry, pose, parent visibility and world transforms follow the source. Remove the child to detach it.
 */
export class MeshOutline extends Renderable<
  HullOutlineMaterial | readonly HullOutlineMaterial[]
> {
  constructor(
    readonly source: Mesh<Material | readonly Material[]>,
    material: HullOutlineMaterial | readonly HullOutlineMaterial[],
  ) {
    const geometry = source.bindGeometry;
    if (geometry.mode !== "triangles" || !geometry.normals)
      throw new RangeError("MeshOutline needs triangles with vertex normals.");
    super(geometry, material, {
      castShadow: false,
      receiveShadow: false,
      frustumCulled: false,
      renderOrder: source.renderOrder + 1,
      depthMode: source.depthMode,
      renderLayer: source.renderLayer,
    });
    this.layers = source.layers;
    source.add(this);
  }
  override get geometry() {
    return this.updateCpuGeometry();
  }
  /** Group and draw intervals come from the authored geometry, including during deformation. */
  get bindGeometry() {
    return this.source.bindGeometry;
  }
  /** Evaluates normals and positions in the exact pose used for the current draw. */
  updateCpuGeometry(worldOf?: (node: Node) => Matrix4) {
    return this.source.updateCpuGeometry(worldOf, undefined, true);
  }
}
