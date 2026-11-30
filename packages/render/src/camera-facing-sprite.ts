import type { SpriteMaterial } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  resolveWorldTransform,
  type Camera,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import type { RenderItem } from "./render-list.js";
import { Sprite, type SpriteOptions } from "./sprite.js";

/** Options for a quad oriented in the active camera's XY plane. */
export interface CameraFacingSpriteOptions extends Omit<
  SpriteOptions,
  "frustumCulled"
> {
  /** Rotation in radians about the sprite anchor, in camera space. */
  screenRotation?: number;
  /** Perspective cameras shrink distant sprites when true (default). */
  sizeAttenuation?: boolean;
}

/** A textured Sprite oriented separately for each camera. The ordinary Sprite
 * keeps its fixed local XY plane. Both share anchor, frame, sizing and material APIs. */
export class CameraFacingSprite extends Sprite {
  #screenRotation = 0;
  /** Screen-space rotation about the anchor in radians. */
  get screenRotation(): number {
    return this.#screenRotation;
  }
  set screenRotation(angle: number) {
    if (!Number.isFinite(angle))
      throw new RangeError("Sprite rotation must be finite.");
    this.#screenRotation = angle;
  }
  /** Whether perspective distance attenuates the projected sprite size. */
  sizeAttenuation: boolean;
  readonly #views = new WeakMap<Node, Matrix4>();
  readonly #rotation = new Matrix4();
  readonly #scale = new Vector3();
  readonly #eye = new Vector3();
  readonly #viewWorld = new Matrix4();

  constructor(
    material: SpriteMaterial,
    options: CameraFacingSpriteOptions = {},
  ) {
    super(material, { ...options, frustumCulled: false });
    this.screenRotation = options.screenRotation ?? 0;
    this.sizeAttenuation = options.sizeAttenuation ?? true;
    Object.assign(this.geometry, {
      itemForView: (item: RenderItem, view: Viewport) => {
        return {
          ...item,
          sourceWorldMatrix: item.worldMatrix,
          worldMatrix: this.worldMatrixForView(view.camera, item.worldMatrix),
        };
      },
    });
  }
  /** Returns a borrowed per-view transform shared by color, ID and CPU ray picking. */
  worldMatrixForView(viewer: Node, world: Matrix4): Matrix4 {
    const camera = viewer as Node &
      Partial<Pick<Camera, "getViewWorldMatrix" | "projectionMatrix">>;
    const cameraWorld =
      camera.getViewWorldMatrix?.(this.#viewWorld) ??
      resolveWorldTransform(viewer);
    let out = this.#views.get(viewer);
    if (!out) {
      out = new Matrix4();
      this.#views.set(viewer, out);
    }
    const m = world.elements;
    let factor = 1;
    if (!this.sizeAttenuation && camera.projectionMatrix?.elements[11] === -1) {
      this.#eye
        .set(m[12], m[13], m[14])
        .applyMatrix4(out.copy(cameraWorld).invert());
      factor = -this.#eye.z;
    }
    this.#scale.set(
      Math.hypot(m[0], m[1], m[2]) * factor,
      Math.hypot(m[4], m[5], m[6]) * factor,
      1,
    );
    return out
      .copy(cameraWorld)
      .multiply(this.#rotation.makeRotationZ(this.screenRotation))
      .scale(this.#scale)
      .copyPosition(world);
  }
}
