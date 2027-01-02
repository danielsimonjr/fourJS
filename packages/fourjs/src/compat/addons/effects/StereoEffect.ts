import { StereoCamera } from "../../cameras.js";
import type { PerspectiveCamera } from "../../cameras.js";
import { Vector2 } from "../../math.js";
import type { Object3D } from "../../object3d.js";

interface StereoHostRenderer {
  autoClear: boolean;
  getScissorTest?(): boolean;
  setScissorTest?(enable: boolean): void;
  setScissor?(x: number, y: number, width: number, height: number): void;
  setViewport?(x: number, y: number, width: number, height: number): void;
  setSize?(width: number, height: number): void;
  getSize(target: Vector2): Vector2;
  clear?(): void;
  render(scene: Object3D, camera: PerspectiveCamera): void;
}

/** Side-by-side stereo rendering effect using compat {@link StereoCamera}. */
export class StereoEffect {
  readonly #renderer: StereoHostRenderer;
  readonly #stereo = new StereoCamera();
  readonly #size = new Vector2();

  constructor(renderer: StereoHostRenderer) {
    this.#renderer = renderer;
    this.#stereo.aspect = 0.5;
  }

  setEyeSeparation(eyeSep: number): void {
    this.#stereo.eyeSep = eyeSep;
  }

  setSize(width: number, height: number): void {
    this.#renderer.setSize?.(width, height);
  }

  render(scene: Object3D, camera: PerspectiveCamera): void {
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    if (camera.parent === null && camera.matrixWorldAutoUpdate)
      camera.updateMatrixWorld();
    this.#stereo.update(camera);
    const currentAutoClear = this.#renderer.autoClear;
    this.#renderer.getSize(this.#size);
    const halfW = this.#size.x / 2;
    const h = this.#size.y;
    if (currentAutoClear) this.#renderer.clear?.();
    this.#renderer.setScissorTest?.(true);

    this.#renderer.setScissor?.(0, 0, halfW, h);
    this.#renderer.setViewport?.(0, 0, halfW, h);
    this.#renderer.render(scene, this.#stereo.cameraL);

    this.#renderer.setScissor?.(halfW, 0, halfW, h);
    this.#renderer.setViewport?.(halfW, 0, halfW, h);
    this.#renderer.render(scene, this.#stereo.cameraR);

    this.#renderer.setScissorTest?.(false);
  }
}
