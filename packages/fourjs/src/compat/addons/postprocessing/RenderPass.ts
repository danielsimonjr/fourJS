import type { Object3D } from "../../object3d.js";
import type { Camera } from "../../cameras.js";
import type { ColorRepresentation } from "../../basic.js";
import { Material } from "../../material.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import {
  Pass,
  destination,
  restoreAfter,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Render a scene into the current read buffer without a ping-pong swap. */
export class RenderPass extends Pass {
  readonly isRenderPass = true;
  override clear = true;
  override needsSwap = false;
  /** Native scene views always start with fresh depth, including when retaining color. */
  clearDepth = false;
  constructor(
    public scene: Object3D,
    public camera: Camera,
    public overrideMaterial: Material | null = null,
    public clearColor: ColorRepresentation | null = null,
    public clearAlpha: number | null = null,
  ) {
    super();
  }
  override render(
    renderer: PassRenderer,
    _writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    restoreAfter(renderer, () => {
      const target = destination(this, readBuffer);
      if (target?.native.disposed)
        throw new Error("RenderPass destination is disposed.");
      renderer.setRenderTarget(target);
      renderer.autoClear = this.clear;
      if (this.clearColor !== null)
        renderer.setClearColor(this.clearColor, renderer.getClearAlpha());
      if (this.clearAlpha !== null) renderer.setClearAlpha(this.clearAlpha);
      const override = this.overrideMaterial;
      if (!override) return renderer.render(this.scene, this.camera);
      if (!(override instanceof Material))
        throw new TypeError("Expected a compatibility override material.");
      const restore: (() => void)[] = [];
      try {
        // SceneRenderer selects LOD levels during the draw. A hidden level
        // may become visible after the temporary materials have been bound.
        this.scene.traverse((node) => {
          if (!(node instanceof Mesh) || "isLineSegments2" in node) return;
          const mesh = node as Mesh<
            import("../../geometry.js").BufferGeometry,
            MeshSurface
          >;
          const original = mesh.material;
          if (original instanceof Material && !original.allowOverride) return;
          const { material, bindGeometry } = mesh.native;
          restore.push(() => {
            mesh.material = original;
            mesh.native.material = material;
            if (mesh.native.bindGeometry !== bindGeometry)
              mesh.native.geometry = bindGeometry;
          });
          mesh.material = override;
        });
        renderer.render(this.scene, this.camera);
      } finally {
        for (const reset of restore) reset();
      }
    });
  }
}
