import type { NodeMaterial } from "@fourjs/materials";
import { Material, type MaterialState } from "./material.js";

/** Mutable draw state shared by material views that compile a typed graph on demand. */
export abstract class GraphMaterial extends Material {
  // Compiling a graph can fail. Editing render state must neither build a
  // pending graph nor replace the native material before validation succeeds.
  readonly #state: MaterialState = {
    visible: true,
    opacity: 1,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    colorWrite: true,
    depthFunc: "lequal",
    side: "front",
    shadowSide: null,
    allowOverride: true,
    forceSinglePass: false,
    alphaToCoverage: false,
    polygonOffset: undefined,
  };
  declare protected nativeMaterial?: NodeMaterial;
  protected override get renderState() {
    return this.#state;
  }

  /** Update draw options in place without invalidating geometry or texture bindings. */
  protected syncGraph(material: NodeMaterial, opacity: number): NodeMaterial {
    material.visible = this.visible;
    material.side = this.#state.side;
    material.shadowSide = this.#state.shadowSide;
    material.forceSinglePass = this.forceSinglePass;
    material.allowOverride = this.allowOverride;
    material.alphaToCoverage = this.alphaToCoverage;
    material.colorWrite = this.colorWrite;
    material.depthFunc = this.#state.depthFunc;
    if (
      material.polygonOffset?.factor !== this.#state.polygonOffset?.factor ||
      material.polygonOffset?.units !== this.#state.polygonOffset?.units
    )
      material.polygonOffset = this.#state.polygonOffset;
    material.depthTest = this.depthTest;
    material.depthWrite = this.depthWrite;
    material.opacity = opacity;
    return material;
  }
  override dispose() {
    this.nativeMaterial?.dispose();
    this.nativeMaterial = undefined;
    this.dispatchEvent({ type: "dispose" });
  }
}
