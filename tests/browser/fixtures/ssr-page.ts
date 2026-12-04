import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import {
  Mesh,
  RenderTarget,
  Texture,
  createScreenSpaceReflectionPass,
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
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";

async function probe(
  backend: "webgl" | "webgpu",
  reverse: boolean,
  perspective = false,
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reverse,
  });
  renderer.resize(96, 32);
  const source = new RenderTarget({
      width: 96,
      height: 32,
      depthTexture: true,
    }),
    target = new RenderTarget({ width: 96, height: 32 });
  const scene = new Scene(),
    camera = perspective
      ? new PerspectiveCamera({
          fieldOfView: Math.PI / 3,
          aspect: 3,
          near: 0.25,
          far: 16,
        })
      : new OrthographicCamera({
          left: -3,
          right: 3,
          top: 1,
          bottom: -1,
          near: 0.25,
          far: 16,
        });
  const geometry = planeGeometry({ width: 1.1, height: 1.5 });
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    blue = new UnlitMaterial({ color: [0, 0, 1, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] });
  const receiver = new Mesh(geometry, red),
    wall = new Mesh(geometry, blue),
    blocker = new Mesh(geometry, green);
  receiver.position.set(0, 0, -3);
  receiver.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 3);
  wall.position.set(1.75, 0, -4);
  blocker.position.set(0.87, 0, -3.5);
  scene.add(camera, receiver, wall);
  const view = createFullscreenViewport(camera);
  const packed = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(238, 128, 191, 128),
    role: "data",
  });
  const read = async (t: RenderTarget) =>
    Array.from(
      new Uint8Array(await renderer.readPixels(t)).subarray(
        4 * (16 * 96 + 48),
        4 * (16 * 96 + 48) + 3,
      ),
    );
  const render = () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, source);
  };
  const draw = async (
    distance: number,
    falloff = false,
    mapped = false,
    thickness = 0.18,
  ) => {
    renderer.renderEffect(
      createScreenSpaceReflectionPass({
        source,
        camera,
        target,
        maxDistance: distance,
        thickness,
        opacity: 1,
        distanceFalloff: falloff,
        kernel: "view-space",
        ...(mapped ? { normals: packed } : {}),
      }),
    );
    return read(target);
  };
  try {
    render();
    const raw = await read(source),
      hit = await draw(3),
      short = await draw(0.4),
      thin = await draw(3, false, false, 1e-6),
      fade = await draw(3, true),
      masked = await draw(3, false, true);
    scene.add(blocker);
    render();
    const near = await draw(3);
    scene.remove(blocker);
    // The ray intersects this depth beyond the right edge. The final visible blue texel must never be extended.
    wall.position.set(3.22, 0, -5.9);
    render();
    const miss = await draw(6);
    return { raw, hit, short, thin, fade, masked, near, miss };
  } finally {
    renderer.dispose();
    source.dispose();
    target.dispose();
    geometry.dispose();
    red.dispose();
    blue.dispose();
    green.dispose();
    packed.dispose();
  }
}
declare global {
  interface Window {
    ssrProbe: typeof probe;
  }
}
window.ssrProbe = probe;
document.body.dataset.ssr = "ready";
