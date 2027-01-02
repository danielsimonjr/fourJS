import { PerspectiveCamera } from "../../cameras.js";
import { BoxGeometry } from "../../geometry.js";
import { AmbientLight, DirectionalLight } from "../../lights.js";
import { Mesh } from "../../mesh.js";
import { Group, Scene } from "../../object3d.js";
import { WebGLRenderer, type RendererOptions } from "../../renderer.js";
import { MeshStandardMaterial } from "../../standard.js";

/** Configuration accepted by {@link initOffscreenScene}. */
export interface OffscreenSceneOptions {
  /** Surface to draw on. Without one the scene only steps and draws nothing. */
  readonly canvas?: RendererOptions["canvas"] | null;
  readonly width?: number;
  readonly height?: number;
  readonly pixelRatio?: number;
  readonly path?: string;
}

/** Handle returned by {@link initOffscreenScene} for offscreen scene stepping and cleanup. */
export interface OffscreenSceneHandle {
  readonly scene: Scene;
  readonly group: Group;
  readonly camera: PerspectiveCamera;
  /** Renderer that animates `canvas`, or `null` when no canvas was given. */
  readonly renderer: WebGLRenderer | null;
  readonly pixelRatio: number;
  readonly path: string;
  step(deltaSeconds?: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

class OffscreenRenderer extends WebGLRenderer {
  protected override resizeSurface(
    width: number,
    height: number,
    ratio: number,
  ): void {
    // The worker owns the final drawing buffer. Submit its dimensions in pixels.
    this.native.resize(Math.floor(width * ratio), Math.floor(height * ratio));
  }
}

/* oxlint-disable import/no-default-export -- r187 three/addons/offscreen/scene.js exports default */
/**
 * Builds a lit, rotating demo scene for the `three/addons/offscreen/scene.js`
 * worker contract. With a canvas it starts a WebGL2 animation loop at once.
 */
export default function initOffscreenScene(
  options?: OffscreenSceneOptions,
): OffscreenSceneHandle;
/** Takes the arguments in the order of the r187 `init()` function. */
export default function initOffscreenScene(
  canvas: NonNullable<OffscreenSceneOptions["canvas"]>,
  width: number,
  height: number,
  pixelRatio?: number,
  path?: string,
): OffscreenSceneHandle;
export default function initOffscreenScene(
  first:
    OffscreenSceneOptions | NonNullable<OffscreenSceneOptions["canvas"]> = {},
  ...rest: [width?: number, height?: number, pixelRatio?: number, path?: string]
): OffscreenSceneHandle {
  const data: OffscreenSceneOptions =
    "getContext" in first
      ? {
          canvas: first,
          width: rest[0],
          height: rest[1],
          pixelRatio: rest[2],
          path: rest[3],
        }
      : first;
  const width = Math.max(1, data.width ?? 300);
  const height = Math.max(1, data.height ?? 150);
  const pixelRatio = Math.max(0.5, data.pixelRatio ?? 1);
  const path = data.path ?? "";

  const camera = new PerspectiveCamera(40, width / height, 1, 1000);
  camera.position.z = 40;

  const scene = new Scene();
  const group = new Group();
  scene.add(group);

  const sun = new DirectionalLight(0xffffff, 3);
  sun.position.set(1, 1, 1);
  scene.add(new AmbientLight(0xffffff, 0.5), sun);

  const geometry = new BoxGeometry(2, 2, 2);
  const material = new MeshStandardMaterial({ color: 0x44aa88 });
  for (let i = 0; i < 6; i++) {
    const mesh = new Mesh(geometry, material);
    const angle = (i / 6) * Math.PI * 2;
    mesh.position.set(Math.cos(angle) * 6, Math.sin(angle) * 6, 0);
    group.add(mesh);
  }

  function step(deltaSeconds = 1 / 60): void {
    const dt =
      Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 1 / 60;
    group.rotation.y += dt * 0.5;
    group.rotation.x += dt * 0.25;
    scene.updateMatrixWorld(true);
  }

  const renderer = data.canvas
    ? new OffscreenRenderer({ canvas: data.canvas, antialias: true })
    : null;
  if (renderer) {
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    let previous: number | undefined;
    renderer.setAnimationLoop((time) => {
      step(previous === undefined ? undefined : (time - previous) / 1000);
      previous = time;
      renderer.render(scene, camera);
    });
  }

  return {
    scene,
    group,
    camera,
    renderer,
    pixelRatio,
    path,
    step,
    resize(nextWidth: number, nextHeight: number): void {
      const w = Math.max(1, nextWidth);
      const h = Math.max(1, nextHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer?.setSize(w, h, false);
    },
    dispose(): void {
      renderer?.dispose();
      geometry.dispose();
      material.dispose();
      scene.dispose();
    },
  };
}
