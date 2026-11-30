import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Lensflare,
  LensflareElement,
  createLensflarePasses,
  Mesh,
  Texture,
  RenderTarget,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(
  backend: "webgl" | "webgpu",
  reversedDepthBuffer: boolean,
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer,
  });
  renderer.resize(96, 64);
  const source = new RenderTarget({
      width: 96,
      height: 64,
      depthTexture: true,
    }),
    target = new RenderTarget({ width: 96, height: 64 });
  const texture = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 255, 255, 255),
  });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    flare = new Lensflare();
  const geometry = planeGeometry({ width: 0.7, height: 1 }),
    material = new UnlitMaterial({ color: [0, 0, 0, 1] });
  const wall = new Mesh(geometry, material);
  flare.position.set(0.5, 0, -4);
  wall.position.set(0.5, 0, -2);
  scene.add(wall);
  scene.add(flare);
  scene.add(camera);
  for (const [distance, color] of [
    [0, [1, 0, 0]],
    [0.5, [0, 1, 0]],
    [1, [0, 0, 1]],
  ] as const)
    flare.addElement(new LensflareElement(texture, 8, distance, [...color]));
  const view = {
    ...createFullscreenViewport(camera),
    normalized: false,
    x: 16,
    y: 8,
    width: 64,
    height: 48,
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const passes = createLensflarePasses({ source, target, view, flare });
  const scratch = new RenderTarget({ width: 96, height: 64 });
  async function frame(chain = passes) {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, source);
    for (const pass of chain) renderer.renderEffect(pass);
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return [64, 48, 32, 37, 11].map((x) =>
      Array.from(bytes.slice((32 * 96 + x) * 4, (32 * 96 + x) * 4 + 3)),
    );
  }
  try {
    wall.visible = false;
    const clear = await frame();
    wall.visible = true;
    const blocked = await frame();
    wall.position.set(0.85, 0, -2);
    const partial = await frame();
    wall.visible = false;
    flare.position.set(2, 0, -4);
    const outside = await frame();
    flare.position.set(0.5, 0, 2);
    const behind = await frame();
    const other = new Lensflare();
    other.position.set(-0.5, 0, -4);
    other.addElement(new LensflareElement(texture, 8, 0, [1, 0, 0]));
    scene.add(other);
    flare.position.set(0.5, 0, -4);
    const chain = createLensflarePasses({
      source,
      target,
      view,
      flare: [flare, other],
      scratch: [scratch],
    });
    const combined = await frame(chain);
    wall.position.set(0.5, 0, -2);
    wall.visible = true;
    const isolated = await frame(chain);
    return { clear, blocked, partial, outside, behind, combined, isolated };
  } finally {
    renderer.dispose();
    source.dispose();
    target.dispose();
    scratch.dispose();
    texture.dispose();
    geometry.dispose();
    material.dispose();
  }
}
declare global {
  interface Window {
    fourLensflareProbe?: typeof probe;
  }
}
window.fourLensflareProbe = probe;
document.body.dataset.lensflare = "ready";
