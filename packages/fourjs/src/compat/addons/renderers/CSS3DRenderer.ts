import type {
  OrthographicCamera as NativeOrtho,
  PerspectiveCamera as NativePerspective,
} from "@fourjs/scene";
import {
  CSS3DObject as NativeCSS3DObject,
  CSS3DRenderer as NativeCSS3DRenderer,
  CSS3DSprite as NativeCSS3DSprite,
  type CssElement,
  type CssRendererOptions,
} from "../../../css-renderer.js";
import type { Camera } from "../../cameras.js";
import { Object3D } from "../../object3d.js";

/** World-space HTML element transformed in CSS 3D, backed by native {@link NativeCSS3DObject}. */
export class CSS3DObject<E extends CssElement = CssElement> extends Object3D {
  readonly isCSS3DObject = true;
  readonly element: E;

  constructor(element?: E, existing?: NativeCSS3DObject<E>) {
    const node = existing ?? new NativeCSS3DObject<E>(element);
    super(node);
    this.type = "CSS3DObject";
    this.element = node.element;
  }
}

/** Camera-facing world-space HTML element backed by native {@link NativeCSS3DSprite}. */
export class CSS3DSprite<
  E extends CssElement = CssElement,
> extends CSS3DObject<E> {
  readonly isCSS3DSprite = true;
  readonly #sprite: NativeCSS3DSprite<E>;

  constructor(element?: E) {
    const sprite = new NativeCSS3DSprite<E>(element);
    super(element, sprite);
    this.type = "CSS3DSprite";
    this.#sprite = sprite;
  }

  /** Counterclockwise roll angle around the view axis in radians. */
  get rotation2D(): number {
    return this.#sprite.rotation2D;
  }
  set rotation2D(value: number) {
    this.#sprite.rotation2D = value;
  }
}

/** Projects {@link CSS3DObject} and {@link CSS3DSprite} nodes using CSS 3D transforms. */
export class CSS3DRenderer<E extends CssElement = CssElement> {
  readonly domElement: E;
  readonly #native: NativeCSS3DRenderer<E>;

  constructor(parameters: CssRendererOptions<E> = {}) {
    this.#native = new NativeCSS3DRenderer<E>(parameters);
    this.domElement = this.#native.domElement;
  }

  /** Return current CSS viewport dimensions. */
  getSize(): { width: number; height: number } {
    return this.#native.getSize();
  }

  /** Resize the CSS 3D viewport in CSS pixels. */
  setSize(width: number, height: number): void {
    this.#native.setSize(width, height);
  }

  /** Project all visible CSS 3D objects in `scene` through `camera`. */
  render(scene: Object3D, camera: Camera): void {
    this.#native.render(
      scene.native,
      camera.native as NativePerspective | NativeOrtho,
    );
  }

  /** Unmount elements placed by this renderer. */
  dispose(): void {
    this.#native.dispose();
  }
}
