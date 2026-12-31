import type { SpriteMaterial, NodeMaterial } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  resolveWorldTransform,
  type Camera,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import type { ViewRenderListOptions } from "./view-list.js";
import type { RenderItem } from "./render-list.js";
import { Sprite, type SpriteOptions } from "./sprite.js";

/** Options for a quad oriented in the active camera's XY plane. */
export interface CameraFacingSpriteOptions extends Omit<
  SpriteOptions,
  "frustumCulled"
> {
  /** Keep local Y vertical for a standing billboard. Defaults to spherical. */
  billboardMode?: "spherical" | "cylindrical";
  /** Pixel sizes use the physical viewport at the sprite origin, before scale and rotation. */
  sizeMode?: "world" | "pixels";
  /** Rotation in radians about the sprite anchor, in camera space. */
  screenRotation?: number;
  /** Perspective cameras shrink distant sprites when true (default). */
  sizeAttenuation?: boolean;
}

/** A textured Sprite oriented separately for each camera. The ordinary Sprite
 * keeps its fixed local XY plane. Both share anchor, frame, sizing and material APIs. */
export class CameraFacingSprite<
  M extends SpriteMaterial | NodeMaterial = SpriteMaterial,
> extends Sprite<M> {
  readonly billboardMode: "spherical" | "cylindrical";
  readonly sizeMode: "world" | "pixels";
  #screenRotation = 0;
  readonly #viewportSizes = new WeakMap<
    Node,
    { width: number; height: number }
  >();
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
  readonly #pixelViews = new WeakMap<Viewport, Matrix4>();
  readonly #views = new WeakMap<Node, Matrix4>();
  readonly #rotation = new Matrix4();
  readonly #scale = new Vector3();
  readonly #eye = new Vector3();
  readonly #viewWorld = new Matrix4();

  constructor(material: M, options: CameraFacingSpriteOptions = {}) {
    super(material, { ...options, frustumCulled: false });
    this.billboardMode = options.billboardMode ?? "spherical";
    this.sizeMode = options.sizeMode ?? "world";
    if (
      this.billboardMode !== "spherical" &&
      this.billboardMode !== "cylindrical"
    )
      throw new RangeError("Unknown sprite billboard mode.");
    if (this.sizeMode !== "world" && this.sizeMode !== "pixels")
      throw new RangeError("Unknown sprite size mode.");
    this.screenRotation = options.screenRotation ?? 0;
    this.sizeAttenuation = options.sizeAttenuation ?? true;
    Object.assign(this.geometry, {
      itemForView: (
        item: RenderItem,
        view: Viewport,
        pixels?: ViewRenderListOptions["pixels"],
      ) => {
        // A vertex recipe can project its own camera-aligned corners. Supply
        // the original object transform so its scale and anchor apply once.
        if (
          this.material.kind === "node" &&
          this.material.graph.clipPosition !== undefined
        )
          return item;
        let worldMatrix = this.worldMatrixForView(
          view.camera,
          item.worldMatrix,
          pixels ?? (view.normalized ? undefined : view),
        );
        // A renderer can prepare multiple lists sharing a camera before drawing.
        if (this.sizeMode === "pixels") {
          const saved = this.#pixelViews.get(view) ?? new Matrix4();
          saved.copy(worldMatrix);
          this.#pixelViews.set(view, saved);
          worldMatrix = saved;
        }
        return { ...item, sourceWorldMatrix: item.worldMatrix, worldMatrix };
      },
    });
  }
  /** Returns a borrowed per-view transform shared by color, ID and CPU ray picking. */
  worldMatrixForView(
    viewer: Node,
    world: Matrix4,
    pixels?: ViewRenderListOptions["pixels"],
  ): Matrix4 {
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
    const projection = camera.projectionMatrix?.elements;
    const perspective = projection?.[11] === -1;
    let factor = 1;
    if (perspective && (!this.sizeAttenuation || this.sizeMode === "pixels")) {
      this.#eye
        .set(m[12], m[13], m[14])
        .applyMatrix4(out.copy(cameraWorld).invert());
      factor = -this.#eye.z;
    }
    this.#scale.setFromMatrixScale(world).multiplyScalar(factor);
    if (this.sizeMode === "pixels") {
      // Picking without a viewport uses this camera's most recent draw size.
      const size = pixels ?? this.#viewportSizes.get(viewer);
      if (
        !projection ||
        !size ||
        !Number.isFinite(size.width) ||
        !Number.isFinite(size.height) ||
        size.width <= 0 ||
        size.height <= 0
      )
        throw new RangeError(
          "Pixel sprites require a camera and positive viewport dimensions.",
        );
      if (pixels) {
        const cached = this.#viewportSizes.get(viewer) ?? {
          width: 0,
          height: 0,
        };
        cached.width = pixels.width;
        cached.height = pixels.height;
        this.#viewportSizes.set(viewer, cached);
      }
      this.#scale.x *= 2 / (size.width * Math.abs(projection[0]));
      this.#scale.y *= 2 / (size.height * Math.abs(projection[5]));
    }
    this.#scale.z = 1;
    if (this.billboardMode === "cylindrical") {
      const c = cameraWorld.elements;
      const dx = perspective ? c[12] - m[12] : c[8];
      const dz = perspective ? c[14] - m[14] : c[10];
      out.makeRotationY(dx === 0 && dz === 0 ? 0 : Math.atan2(dx, dz));
    } else out.copy(cameraWorld);
    return out
      .multiply(this.#rotation.makeRotationZ(this.screenRotation))
      .scale(this.#scale)
      .copyPosition(world);
  }
}
