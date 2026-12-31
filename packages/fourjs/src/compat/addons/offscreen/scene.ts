import { PerspectiveCamera } from "../../cameras.js";
import { BoxGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { Group, Scene } from "../../object3d.js";
import { MeshStandardMaterial } from "../../standard.js";

/** Configuration accepted by {@link initOffscreenScene}. */
export interface OffscreenSceneOptions {
  readonly canvas?: unknown;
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
  readonly pixelRatio: number;
  readonly path: string;
  step(deltaSeconds?: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

/* oxlint-disable import/no-default-export -- r187 three/addons/offscreen/scene.js exports default */
/**
 * Initializes a lightweight fourJS compatibility scene graph matching the
 * `three/addons/offscreen/scene.js` worker demo contract.
 */
export default function initOffscreenScene(
  data: OffscreenSceneOptions = {},
): OffscreenSceneHandle {
  const width = Math.max(1, data.width ?? 300);
  const height = Math.max(1, data.height ?? 150);
  const pixelRatio = Math.max(0.5, data.pixelRatio ?? 1);
  const path = data.path ?? "";

  const camera = new PerspectiveCamera(40, width / height, 1, 1000);
  camera.position.z = 40;

  const scene = new Scene();
  const group = new Group();
  scene.add(group);

  const geometry = new BoxGeometry(2, 2, 2);
  const material = new MeshStandardMaterial({ color: 0x44aa88 });
  for (let i = 0; i < 6; i++) {
    const mesh = new Mesh(geometry, material);
    const angle = (i / 6) * Math.PI * 2;
    mesh.position.set(Math.cos(angle) * 6, Math.sin(angle) * 6, 0);
    group.add(mesh);
  }

  return {
    scene,
    group,
    camera,
    pixelRatio,
    path,
    step(deltaSeconds = 1 / 60): void {
      const dt =
        Number.isFinite(deltaSeconds) && deltaSeconds > 0
          ? deltaSeconds
          : 1 / 60;
      group.rotation.y += dt * 0.5;
      group.rotation.x += dt * 0.25;
      scene.updateMatrixWorld(true);
    },
    resize(nextWidth: number, nextHeight: number): void {
      const w = Math.max(1, nextWidth);
      const h = Math.max(1, nextHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
      scene.dispose();
    },
  };
}
