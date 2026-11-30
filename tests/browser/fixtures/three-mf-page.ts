import { AssetManager, createThreeMfLoader } from "@fourjs/assets";
import { instantiateThreeMf } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";
import type { Mesh as ReferenceMesh } from "three";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";

/** Draws the Consortium's vertex-colored pyramid from its zipped build and returns real target pixels. */
async function renderPyramid(file: string, backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const manager = new AssetManager({
    fetch: () =>
      Promise.resolve(
        new Response(Uint8Array.from(atob(file), (c) => c.charCodeAt(0))),
      ),
  });
  const loader = createThreeMfLoader(),
    asset = await manager.load("pyramid.3mf", loader);
  const renderer =
      backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer(),
    canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 }),
    scene = new Scene(),
    build = instantiateThreeMf(asset);
  scene.ambientLight.fill(1);
  scene.add(build.scene);
  const camera = new OrthographicCamera({
    left: -0.001,
    right: 0.011,
    bottom: -0.001,
    top: 0.011,
    near: 0.001,
    far: 1,
  });
  camera.position.z = 0.1;
  camera.updateProjectionMatrix();
  try {
    const reference = new ThreeMFLoader().parse(
      Uint8Array.from(atob(file), (c) => c.charCodeAt(0)).buffer,
    );
    const referenceCorners: number[][] = [];
    reference.traverse((node) => {
      const mesh = node as ReferenceMesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute("position"),
        color = mesh.geometry.getAttribute("color");
      for (let i = 0; i < (mesh.geometry.index?.count ?? pos.count); i++) {
        const j = mesh.geometry.index?.getX(i) ?? i;
        referenceCorners.push([
          pos.getX(j) * asset.metersPerUnit,
          pos.getY(j) * asset.metersPerUnit,
          pos.getZ(j) * asset.metersPerUnit,
          color.getX(j),
          color.getY(j),
          color.getZ(j),
        ]);
      }
    });
    const nativeCorners = build.meshes.flatMap(({ geometry }) =>
      Array.from(geometry.indices ?? [], (j) => [
        ...geometry.positions.subarray(j * 3, j * 3 + 3),
        ...geometry.colors!.subarray(j * 4, j * 4 + 3),
      ]),
    );
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    let drawn = 0;
    const dominant = [0, 0, 0];
    for (let i = 0; i < bytes.length; i += 4) {
      const rgb = [bytes[i], bytes[i + 1], bytes[i + 2]],
        max = Math.max(...rgb);
      if (max > 20) {
        drawn++;
        dominant[rgb.indexOf(max)]++;
      }
    }
    return { drawn, dominant, nativeCorners, referenceCorners };
  } finally {
    build.dispose();
    target.dispose();
    renderer.dispose();
    manager.release("pyramid.3mf", loader);
    manager.dispose();
  }
}
declare global {
  interface Window {
    fourThreeMfProbe?: typeof renderPyramid;
  }
}
window.fourThreeMfProbe = renderPyramid;
