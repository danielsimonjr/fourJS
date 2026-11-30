import { Matrix4 } from "@fourjs/math";
import { HTMLTexture, type Mesh } from "@fourjs/render";
import {
  copyCameraProjection,
  resolveWorldTransform,
  type Camera,
} from "@fourjs/scene";

interface LiveElement {
  offsetWidth: number;
  offsetHeight: number;
  style: {
    position: string;
    left: string;
    top: string;
    transform: string;
    transformOrigin: string;
  };
}

/** Projects live HTML texture elements onto the front bounds of their meshes for browser input. */
export class InteractionManager {
  readonly #objects = new Set<Mesh>();
  #canvas?: { readonly clientWidth: number; readonly clientHeight: number };
  #camera?: Camera;
  readonly #view = new Matrix4();
  readonly #frame = new Matrix4();
  readonly #local = new Matrix4();
  /** Registers meshes, with duplicate registrations coalesced. */
  add(...objects: Mesh[]) {
    for (const object of objects) this.#objects.add(object);
    return this;
  }
  /** Stops updating the supplied meshes. */
  remove(...objects: Mesh[]) {
    for (const object of objects) this.#objects.delete(object);
    return this;
  }
  /** Uses the canvas's CSS viewport and the active camera. */
  connect(
    canvas: { readonly clientWidth: number; readonly clientHeight: number },
    camera: Camera,
  ) {
    this.#canvas = canvas;
    this.#camera = camera;
    return this;
  }
  /** Stops projection and releases the camera and canvas. */
  disconnect() {
    this.#camera = undefined;
    this.#canvas = undefined;
  }
  /** Updates DOM transforms after camera, mesh or layout changes. */
  update() {
    const camera = this.#camera,
      canvas = this.#canvas;
    if (!camera || !canvas) return;
    const w = canvas.clientWidth / 2,
      h = canvas.clientHeight / 2;
    camera.getViewWorldMatrix(this.#view).invert();
    this.#frame
      .set(w, 0, 0, w, 0, -h, 0, h, 0, 0, 1, 0, 0, 0, 0, 1)
      .multiply(
        copyCameraProjection(camera, this.#local, "negative-one-to-one"),
      )
      .multiply(this.#view);
    for (const mesh of this.#objects) {
      const material = mesh.material,
        texture = "map" in material ? material.map : null;
      if (!(texture instanceof HTMLTexture)) continue;
      const element = texture.element as
        (LiveElement & { parentElement: object | null }) | null;
      if (!element?.offsetWidth || !element.offsetHeight) continue;
      const { min, max } = mesh.geometry.bounds;
      const width = max.x - min.x,
        height = max.y - min.y;
      if (!(width > 0 && height > 0)) continue;
      this.#local
        .set(
          width / element.offsetWidth,
          0,
          0,
          -width / 2,
          0,
          -height / element.offsetHeight,
          0,
          height / 2,
          0,
          0,
          1,
          max.z,
          0,
          0,
          0,
          1,
        )
        .premultiply(resolveWorldTransform(mesh))
        .premultiply(this.#frame);
      const style = element.style;
      style.position = "absolute";
      style.left = style.top = "0px";
      style.transformOrigin = "0 0";
      style.transform = "matrix3d(" + this.#local.elements.join(",") + ")";
    }
  }
}
