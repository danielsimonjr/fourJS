import {
  CSS2DObject as NativeCSS2DObject,
  CSS2DRenderer as NativeCSS2DRenderer,
  type CssElement,
  type CssRendererOptions,
} from "../../../css-renderer.js";
import type { Camera } from "../../cameras.js";
import { Vector2 } from "../../math.js";
import { Object3D } from "../../object3d.js";

/** HTML label anchored to a 3D scene point, backed by native {@link NativeCSS2DObject}. */
export class CSS2DObject<E extends CssElement = CssElement> extends Object3D {
  readonly isCSS2DObject = true;
  readonly element: E;
  readonly center: Vector2;
  readonly #node: NativeCSS2DObject<E>;

  constructor(element?: E) {
    const node = new NativeCSS2DObject<E>(element);
    super(node);
    this.type = "CSS2DObject";
    this.#node = node;
    this.element = node.element;
    this.center = new Vector2(0.5, 0.5);
  }

  /** Sync mutable compat center and renderOrder onto the native CSS2D node. */
  syncNative(): void {
    this.#node.center.set(this.center.x, this.center.y);
    this.#node.renderOrder = this.renderOrder;
  }
}

/** Projects {@link CSS2DObject} labels over a viewport, backed by native {@link NativeCSS2DRenderer}. */
export class CSS2DRenderer<E extends CssElement = CssElement> {
  readonly domElement: E;
  readonly #native: NativeCSS2DRenderer<E>;

  constructor(parameters: CssRendererOptions<E> = {}) {
    this.#native = new NativeCSS2DRenderer<E>(parameters);
    this.domElement = this.#native.domElement;
  }

  /** Order labels by renderOrder and camera distance when true. */
  get sortObjects(): boolean {
    return this.#native.sortObjects;
  }
  set sortObjects(value: boolean) {
    this.#native.sortObjects = value;
  }

  /** Return current CSS viewport dimensions. */
  getSize(): { width: number; height: number } {
    return this.#native.getSize();
  }

  /** Resize the overlay viewport in CSS pixels. */
  setSize(width: number, height: number): void {
    this.#native.setSize(width, height);
  }

  /** Project all visible `CSS2DObject` nodes in `scene` through `camera`. */
  render(scene: Object3D, camera: Camera): void {
    scene.traverse((obj) => {
      if (obj instanceof CSS2DObject) obj.syncNative();
    });
    this.#native.render(scene.native, camera.native);
  }

  /** Unmount elements placed by this renderer. */
  dispose(): void {
    this.#native.dispose();
  }
}
