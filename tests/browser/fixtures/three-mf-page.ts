import { AssetManager, createThreeMfLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";

/** Draws the Consortium's vertex-colored pyramid from its zipped build and returns real target pixels. */
async function renderPyramid(file: string, backend: "webgl" | "webgpu") {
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
    geometries: BufferGeometry[] = [];
  const material = new UnlitMaterial({ vertexColors: true });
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
    for (const ref of asset.instances) {
      const source = asset.objects.find(
        (o) => o.id === ref.objectId,
      )!.geometry!;
      const geometry = new BufferGeometry(source);
      geometries.push(geometry);
      const mesh = new Mesh(geometry, material);
      mesh.transform.matrixAutoUpdate = false;
      mesh.transform.setLocalMatrix(new Matrix4().fromArray(ref.transform));
      scene.add(mesh);
    }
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
    return { drawn, dominant };
  } finally {
    for (const g of geometries) g.dispose();
    material.dispose();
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
