import { planeGeometry } from "@fourjs/geometry";
import { ShadowMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, ShadowMapViewer } from "@fourjs/render";
import {
  WebglRenderer,
  registerGlShadowAtlas,
  registerShadowPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  DirectionalLight,
  OrthographicCamera,
  PointLight,
  Scene,
  SpotLight,
  setSpotShadowProjection,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shadow-map-viewer-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(backend: "webgl" | "webgpu") {
  const r187 = recorded.inOrder(`${backend}`);
  registerGlShadowAtlas();
  registerShadowPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(40, 24);
  const viewer = new ShadowMapViewer(renderer),
    target = new RenderTarget({ width: 40, height: 24 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 5,
  });
  camera.position.z = 2;
  const scene = new Scene(),
    sun = new DirectionalLight({
      castShadow: true,
      shadow: { mapSize: 16, extent: 1, near: 0.1, far: 2.6 },
    });
  sun.position.z = 2;
  const spot = new SpotLight({
    castShadow: true,
    shadow: { mapSize: 16, near: 0.1, far: 2.6 },
    outerConeAngle: 0.5,
  });
  spot.position.set(100, 0, 2);
  const point = new PointLight({
    castShadow: true,
    shadow: { mapSize: 16, near: 0.1, far: 4 },
  });
  point.position.set(0, 0, 3);
  const geo = planeGeometry({ width: 1, height: 1 }),
    transparent = new UnlitMaterial({
      shadowSide: "double",
      colorWrite: false,
      depthWrite: false,
    }),
    blocker = new Mesh(geo, transparent);
  blocker.position.set(-0.5, 0.5, 1.5);
  const catcher = new ShadowMaterial(),
    receiver = new Mesh(geo, catcher);
  receiver.castShadow = false;
  scene.add(camera, sun, spot, point, blocker, receiver);
  const rect = { x: 3, y: 5, width: 16, height: 16 };
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [1, 0, 0, 1] as [number, number, number, number],
  };
  const draw = () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
  };
  const read = async () => {
    const b = new Uint8Array(await renderer.readPixels(target)),
      tile = [];
    for (let y = rect.y; y < rect.y + rect.height; y++)
      for (let x = rect.x; x < rect.x + rect.width; x++)
        tile.push(b[(y * 40 + x) * 4]);
    return {
      tile,
      outside: Array.from(b.slice(0, 4)),
      second: Array.from(b.slice((8 * 40 + 28) * 4, (8 * 40 + 28) * 4 + 4)),
    };
  };
  try {
    draw();
    const ok = viewer.render(sun, rect, target);
    const spotOk = viewer.render(spot, { ...rect, x: 22 }, target);
    const first = await read();
    const faces = [];
    for (let face = 0; face < 6; face++) {
      if (!viewer.render(point, rect, target, face))
        throw new Error("Missing point face");
      faces.push(Math.max(...(await read()).tile));
    }
    blocker.position.set(-0.5, 0.5, 1);
    draw();
    viewer.render(0, rect, target);
    const next = await read();
    const focused = [];
    spot.position.set(0, 0, 2);
    spot.range = 2.6;
    blocker.position.set(0.18, 0.1, 1);
    blocker.scale.set(0.31, 0.26, 1);
    for (const focus of [0.7, 1.15]) {
      setSpotShadowProjection(spot, focus, 1.5);
      draw();
      viewer.render(spot, rect, target);
      focused.push({
        native: (await read()).tile,
        upstream: r187<number[]>("reference"),
      });
    }
    sun.castShadow = false;
    spot.castShadow = false;
    point.castShadow = false;
    draw();
    const stale = viewer.render(sun, rect, target);
    return {
      first,
      focused,
      next,
      faces,
      ok,
      spotOk,
      stale,
      reference: r187<number[]>("reference"),
    };
  } finally {
    viewer.dispose();
    target.dispose();
    geo.dispose();
    transparent.dispose();
    catcher.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    shadowMapViewerProbe: typeof probe;
  }
}
window.shadowMapViewerProbe = probe;
document.body.dataset["shadowViewer"] = "ready";
