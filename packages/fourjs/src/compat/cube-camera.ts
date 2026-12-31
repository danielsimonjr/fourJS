import { GL_CUBE_FACE_AIMS } from "@fourjs/render";
import type { WebglRenderer } from "@fourjs/render-webgl";
import type { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Matrix4,
  Vector3,
  Vector4,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "./math.js";
import { Object3D } from "./object3d.js";
import { ArrayCamera, PerspectiveCamera } from "./cameras.js";
import { WebGLCubeRenderTarget, cubeDraw } from "./render-target.js";
import type { SceneRenderer } from "./renderer.js";

/** Capture six local directions as a single atlas. WebGL publishes synchronously.
 * Await update on WebGPU to wait for the staging-buffer transfer. */
export class CubeCamera extends Object3D {
  readonly isCubeCamera = true;
  override type = "CubeCamera";
  activeMipmapLevel = 0;
  coordinateSystem: number | null = null;
  readonly #views = new ArrayCamera();
  constructor(
    near: number,
    far: number,
    public renderTarget: WebGLCubeRenderTarget,
  ) {
    super();
    if (!(renderTarget instanceof WebGLCubeRenderTarget))
      throw new TypeError("CubeCamera requires a cube render target.");
    if (!(near > 0 && near < far && Number.isFinite(far)))
      throw new RangeError(
        "Cube camera clipping planes must satisfy 0 < near < far.",
      );
    for (let i = 0; i < 6; i++) {
      const eye = new PerspectiveCamera(90, 1, near, far);
      eye.viewport = new Vector4();
      this.#views.cameras.push(eye);
      this.add(eye);
    }
    this.coordinateSystem = WebGLCoordinateSystem;
    this.updateCoordinateSystem();
  }
  /** Both backends sample the same native face layout. Clip depth differs. */
  updateCoordinateSystem() {
    if (
      this.coordinateSystem !== WebGLCoordinateSystem &&
      this.coordinateSystem !== WebGPUCoordinateSystem
    )
      throw new RangeError("Unsupported cube camera coordinate system.");
    for (const [i, eye] of this.#views.cameras.entries()) {
      const [x, y, z, ux, uy, uz] = GL_CUBE_FACE_AIMS[i];
      eye.up.set(ux, uy, uz);
      eye.quaternion.setFromRotationMatrix(
        new Matrix4().lookAt(new Vector3(), new Vector3(x, y, z), eye.up),
      );
      eye.coordinateSystem = this.coordinateSystem;
      eye.updateProjectionMatrix();
    }
  }
  update(renderer: SceneRenderer<WebglRenderer>, scene: Object3D): void;
  update(
    renderer: SceneRenderer<WebgpuRenderer>,
    scene: Object3D,
  ): Promise<void>;
  update(
    renderer: SceneRenderer<WebglRenderer | WebgpuRenderer>,
    scene: Object3D,
  ): void | Promise<void>;
  update(
    renderer: SceneRenderer<WebglRenderer | WebgpuRenderer>,
    scene: Object3D,
  ): void | Promise<void> {
    const level = this.activeMipmapLevel;
    const edge = this.renderTarget.edge(level);
    const system =
      renderer.native.capabilities.backend === "webgpu"
        ? WebGPUCoordinateSystem
        : WebGLCoordinateSystem;
    if (this.coordinateSystem !== system) {
      this.coordinateSystem = system;
      this.updateCoordinateSystem();
    }
    this.updateWorldMatrix(true, true);
    this.matrixWorld.decompose(
      this.#views.position,
      this.#views.quaternion,
      this.#views.scale,
    );
    for (const [i, eye] of this.#views.cameras.entries()) {
      eye.layers.mask = this.layers.mask;
      eye.viewport!.set((i % 3) * edge, Math.floor(i / 3) * edge, edge, edge);
    }
    return this.renderTarget[cubeDraw](
      renderer.native,
      level,
      undefined,
      (atlas) => {
        const previous = renderer.getRenderTarget();
        const face = renderer.getActiveCubeFace();
        const mip = renderer.getActiveMipmapLevel();
        try {
          renderer.setRenderTarget(atlas);
          renderer.render(scene, this.#views);
        } finally {
          renderer.setRenderTarget(previous, face, mip);
        }
      },
    );
  }
}
