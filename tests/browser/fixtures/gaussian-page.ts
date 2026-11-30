import { GaussianSplatMesh, RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";

/** Reads the center, major axis and minor axis of two overlapping oriented splats. */
export async function probeGaussianSplats(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 33;
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(33, 33);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  const harmonics = new Uint8Array(18).fill(128);
  const scene = new Scene(),
    mesh = new GaussianSplatMesh({
      harmonics,
      harmonicDegree: 1,
      positions: new Float32Array([0, 0, 0, 0, 0, 1]),
      covariances: new Float32Array([
        0.12, 0, 0, 0.003, 0, 0.01, 0.12, 0, 0, 0.003, 0, 0.01,
      ]),
      colors: new Uint8Array([0, 0, 255, 255, 255, 0, 0, 128]),
    });
  scene.add(mesh);
  resolveWorldTransforms(scene);
  mesh.updateSplats(
    camera,
    33,
    33,
    backend === "webgl" ? "negative-one-to-one" : "zero-to-one",
  );
  const view = {
      ...createFullscreenViewport(camera),
      clearColor: [0, 0, 0, 1] as [number, number, number, number],
    },
    target = new RenderTarget({ width: 33, height: 33 });
  renderer.render(scene, [view], undefined, target);
  const data = new Uint8Array(await renderer.readPixels(target));
  const at = (x: number, y: number) =>
    Array.from(data.subarray(4 * (y * 33 + x), 4 * (y * 33 + x) + 4));
  const result = [at(16, 16), at(21, 16), at(16, 21)];
  // With a negative-Z viewing direction this coefficient adds green to both splats.
  harmonics[4] = 0;
  harmonics[13] = 0;
  mesh.updateSplats(
    camera,
    33,
    33,
    backend === "webgl" ? "negative-one-to-one" : "zero-to-one",
  );
  renderer.render(scene, [view], undefined, target);
  const shaded = new Uint8Array(await renderer.readPixels(target));
  result.push(
    Array.from(shaded.subarray(4 * (16 * 33 + 16), 4 * (16 * 33 + 16) + 4)),
  );
  mesh.dispose();
  renderer.dispose();
  target.dispose();
  return result;
}
