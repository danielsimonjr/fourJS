import { Mesh as NativeMesh } from "@fourjs/render";
import type { Node } from "@fourjs/scene";
import { BufferGeometry } from "../../geometry.js";
import { Object3D } from "../../object3d.js";
import {
  raycastMesh,
  type Intersection,
  type Raycaster,
} from "../../raycaster.js";

/** View of a mesh that a native object owns. It follows its current resources. */
class NativeMeshView extends Object3D {
  readonly isMesh = true;
  override type = "Mesh";
  declare readonly native: NativeMesh;
  #geometry?: BufferGeometry;

  get geometry(): BufferGeometry {
    const source = this.native.geometry;
    if (this.#geometry?.native !== source)
      this.#geometry = new BufferGeometry(source);
    return this.#geometry;
  }

  /** The native material, in the shape that the raycaster reads. */
  get material() {
    const native = this.native.material;
    return { native, visible: native.visible, wireframe: false };
  }

  override raycast(raycaster: Raycaster, hits: Intersection[]): void {
    raycastMesh(this, raycaster, hits);
  }
}

/**
 * Gives `root` and its descendants compatibility views, so that `children`,
 * `traverse()` and recursive raycasts reach them. The native owner keeps the
 * resources. Returns the view of `root`.
 */
export function viewNativeTree(root: Node): Object3D {
  const view =
    root instanceof NativeMesh ? new NativeMeshView(root) : new Object3D(root);
  for (const child of root.children) viewNativeTree(child);
  return view;
}
