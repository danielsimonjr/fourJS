import {
  ArrayCamera,
  StereoCamera,
  type PerspectiveCamera,
} from "../../cameras.js";
import { Vector2, Vector4 } from "../../math.js";
import type { Object3D } from "../../object3d.js";

interface StereoHostRenderer {
  setSize?(width: number, height: number): void;
  getSize(target: Vector2): Vector2;
  getDrawingBufferSize?(target: Vector2): Vector2;
  getRenderTarget?(): { width: number; height: number } | null;
  render(scene: Object3D, camera: PerspectiveCamera): void;
}

/** Side-by-side stereo rendering effect using compat {@link StereoCamera}. */
export class StereoEffect {
  readonly #renderer: StereoHostRenderer;
  readonly #stereo = new StereoCamera();
  readonly #views = new ArrayCamera([
    this.#stereo.cameraL,
    this.#stereo.cameraR,
  ]);
  readonly #size = new Vector2();
  readonly #leftViewport = new Vector4();
  readonly #rightViewport = new Vector4();

  constructor(renderer: StereoHostRenderer) {
    this.#renderer = renderer;
    this.#stereo.aspect = 0.5;
    this.#stereo.cameraL.viewport = this.#leftViewport;
    this.#stereo.cameraR.viewport = this.#rightViewport;
  }

  setEyeSeparation(eyeSep: number): void {
    this.#stereo.eyeSep = eyeSep;
  }

  setSize(width: number, height: number): void {
    this.#renderer.setSize?.(width, height);
  }

  render(scene: Object3D, camera: PerspectiveCamera): void {
    const target = this.#renderer.getRenderTarget?.();
    if (target) this.#size.set(target.width, target.height);
    else if (this.#renderer.getDrawingBufferSize)
      this.#renderer.getDrawingBufferSize(this.#size);
    else this.#renderer.getSize(this.#size);

    const { x: width, y: height } = this.#size;
    const leftWidth = Math.floor(width / 2);
    this.#leftViewport.set(0, 0, leftWidth, height);
    this.#rightViewport.set(leftWidth, 0, width - leftWidth, height);
    this.#stereo.update(camera);
    this.#views.position.setFromMatrixPosition(camera.matrixWorld);
    this.#renderer.render(scene, this.#views);
  }
}
