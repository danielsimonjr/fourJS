import { HTMLMesh as NativeHTMLMesh } from "../../../html-mesh.js";
import { Object3D } from "../../object3d.js";

/** Interactive DOM-to-texture plane backed by native {@link NativeHTMLMesh}. */
class CompatHTMLMesh extends Object3D {
  readonly isHTMLMesh = true;
  override type = "HTMLMesh";
  declare readonly native: NativeHTMLMesh;

  constructor(dom: ConstructorParameters<typeof NativeHTMLMesh>[0]) {
    super(new NativeHTMLMesh(dom));
  }

  update(): void {
    this.native.update();
  }

  override dispose(): void {
    this.native.dispose();
    super.dispose();
  }
}

export { CompatHTMLMesh as HTMLMesh };
