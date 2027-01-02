import type { Material } from "@fourjs/materials";
import type { Mesh as NativeMesh } from "@fourjs/render";
import type { Camera as NativeCamera } from "@fourjs/scene";
import { InteractionManager as NativeInteractionManager } from "../../../interaction-manager.js";
import type { Camera } from "../../cameras.js";
import type { Mesh } from "../../mesh.js";

/** CSS viewport element accepted by {@link InteractionManager.connect}. */
export interface InteractionCanvas {
  readonly clientWidth: number;
  readonly clientHeight: number;
}

/** Mesh accepted by {@link InteractionManager}, either a compat or native mesh. */
export type InteractiveMeshInput = Mesh | NativeMesh<Material>;

/** Camera accepted by {@link InteractionManager}, either a compat or native camera. */
export type InteractiveCameraInput = Camera | NativeCamera;

function unwrapMesh(mesh: InteractiveMeshInput): NativeMesh {
  const native = "native" in mesh ? mesh.native : mesh;
  return native as NativeMesh;
}

function unwrapCamera(camera: InteractiveCameraInput): NativeCamera {
  return "native" in camera ? camera.native : camera;
}

/** Projects live HTMLTexture elements onto the front faces of their meshes for DOM interaction. */
export class InteractionManager {
  readonly #native = new NativeInteractionManager();

  /** Registers one or more meshes with HTMLTexture maps for CSS projection. */
  add(...objects: InteractiveMeshInput[]): this {
    this.#native.add(...objects.map(unwrapMesh));
    return this;
  }

  /** Stops projecting the supplied meshes. */
  remove(...objects: InteractiveMeshInput[]): this {
    this.#native.remove(...objects.map(unwrapMesh));
    return this;
  }

  /** Connects the manager to a canvas viewport and active camera. */
  connect(canvas: InteractionCanvas, camera: InteractiveCameraInput): this {
    this.#native.connect(canvas, unwrapCamera(camera));
    return this;
  }

  /** Disconnects the active canvas and camera. */
  disconnect(): void {
    this.#native.disconnect();
  }

  /** Recomputes CSS matrix3d transforms for every registered mesh. */
  update(): void {
    this.#native.update();
  }
}
