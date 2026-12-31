import type { Renderer as NativeRenderer } from "@fourjs/render";
import { ViewHelper as NativeViewHelper } from "../../../view-helper.js";
import type { Camera } from "../../cameras.js";
import { Vector3 } from "../../math.js";
import { Object3D } from "../../object3d.js";

/** Viewport surface contract accepted by {@link ViewHelper}. */
export interface ViewHelperSurface {
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}

/** Interactive viewport axis-orientation gizmo backed by native {@link NativeViewHelper}. */
export class ViewHelper extends Object3D {
  readonly isViewHelper = true;
  readonly center = new Vector3();
  readonly #helper: NativeViewHelper;

  constructor(camera: Camera, domElement: ViewHelperSurface) {
    super();
    this.type = "ViewHelper";
    this.#helper = new NativeViewHelper(camera.native, domElement);
  }

  get animating(): boolean {
    return this.#helper.animating;
  }

  setLabels(labelX?: string, labelY?: string, labelZ?: string): void {
    this.#helper.setLabels(labelX, labelY, labelZ);
  }

  setLabelStyle(font?: string, color?: string, radius?: number): void {
    this.#helper.setLabelStyle(font, color, radius);
  }

  render(renderer: {
    native?: Pick<NativeRenderer, "render">;
    render?: unknown;
  }): void {
    this.#helper.center.set(this.center.x, this.center.y, this.center.z);
    if (renderer.native) {
      this.#helper.render(renderer.native);
    }
  }

  handleClick(event: { clientX: number; clientY: number }): boolean {
    this.#helper.center.set(this.center.x, this.center.y, this.center.z);
    return this.#helper.handleClick(event);
  }

  update(delta: number): void {
    this.#helper.center.set(this.center.x, this.center.y, this.center.z);
    this.#helper.update(delta);
  }

  override dispose(): void {
    this.#helper.dispose();
    super.dispose();
  }
}
