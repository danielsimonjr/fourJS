import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  FrustumArray,
  createRenderStatistics,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  PerspectiveCamera,
  StereoCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Measures the horizontal foreground centroid in each half of a real stereo render target. */
export async function probeStereoCamera(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(64, 32);
  const source = new PerspectiveCamera({ fieldOfView: Math.PI / 2, aspect: 2 });
  const rig = new StereoCamera({ eyeSeparation: 2, convergence: 4 });
  rig.update(
    source,
    backend === "webgl" ? "negative-one-to-one" : "zero-to-one",
  );
  const scene = new Scene();
  const geometry = planeGeometry({ width: 0.5, height: 0.5 });
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const mesh = new Mesh(geometry, material);
  mesh.transform.position.set(0, 0, -2);
  scene.add(mesh);
  resolveWorldTransforms(scene);
  const views = [rig.left, rig.right].map((eye, i) => ({
    ...createFullscreenViewport(eye),
    id: i === 0 ? "left" : "right",
    x: i / 2,
    width: 0.5,
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  }));
  const target = new RenderTarget({ width: 64, height: 32 });
  try {
    renderer.render(scene, views, undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    const eyes = [0, 32].map((start) => {
      let count = 0,
        sum = 0;
      for (let x = 0; x < 32; x++) {
        if (pixels[(16 * 64 + start + x) * 4] > 128) {
          count++;
          sum += x + 0.5;
        }
      }
      return { count, center: sum / count };
    });
    mesh.position.set(2.3, 0, -2);
    resolveWorldTransforms(scene);
    const stats = createRenderStatistics();
    renderer.statistics = stats;
    renderer.render(scene, views, undefined, target);
    const separate = stats.drawCalls;
    const narrow = new Uint8Array(await renderer.readPixels(target));
    const union = new FrustumArray().setFromCameras(views);
    stats.drawCalls = 0;
    renderer.render(
      scene,
      views.map((view) => ({ ...view, cullingFrustum: union })),
      undefined,
      target,
    );
    const shared = stats.drawCalls,
      wide = new Uint8Array(await renderer.readPixels(target));
    return {
      eyes,
      separate,
      shared,
      samePixels: wide.every((v, i) => v === narrow[i]),
    };
  } finally {
    target.dispose();
    geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
}
