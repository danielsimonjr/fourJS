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
import * as THREE from "three";
import { WebGPURenderer } from "three/webgpu";
import { ShadowMapViewer as ThreeGpuViewer } from "three/addons/utils/ShadowMapViewerGPU.js";
import { ShadowMapViewer as ThreeViewer } from "three/addons/utils/ShadowMapViewer.js";

/** Renders a real orthographic r187 shadow into the reference HUD. BasicShadowMap
 * stores depth on depthTexture; the GL viewer reads its supplied map.texture. */
async function reference(gpu: boolean, focus?: number) {
  const r = gpu ? new WebGPURenderer() : new THREE.WebGLRenderer();
  if ("init" in r) await r.init();
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.BasicShadowMap;
  const target = new THREE.WebGLRenderTarget(16, 16);
  r.setSize(16, 16);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  const sun =
    focus === undefined
      ? new THREE.DirectionalLight()
      : new THREE.SpotLight(0xffffff, 1, 2.6, 0.5);
  if (sun instanceof THREE.SpotLight) {
    sun.shadow.focus = focus!;
    sun.shadow.aspect = 1.5;
  }
  sun.position.z = 2;
  sun.position.y = 0;
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 2.6,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(16, 16);
  const geometry = new THREE.PlaneGeometry(1, 1),
    material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const blocker = new THREE.Mesh(geometry, material);
  blocker.position.set(-0.5, 0.5, 1.5);
  if (focus !== undefined) {
    blocker.position.set(0.18, 0.1, 1);
    blocker.scale.set(0.31, 0.26, 1);
  }
  blocker.castShadow = true;
  const scene = new THREE.Scene();
  const receiving = new THREE.MeshLambertMaterial();
  const receiver = new THREE.Mesh(geometry, receiving);
  receiver.receiveShadow = true;
  scene.add(sun, sun.target, blocker, receiver);
  r.setRenderTarget(target);
  r.render(scene, camera);
  const proxy = new THREE.DirectionalLight();
  const map = new THREE.WebGLRenderTarget(16, 16);
  const previous = map.texture;
  if (!gpu) map.texture = sun.shadow.map!.depthTexture!;
  proxy.shadow.map = map;
  const viewer = gpu ? new ThreeGpuViewer(sun) : new ThreeViewer(proxy);
  viewer.position.set(0, 0);
  viewer.size.set(window.innerWidth, window.innerHeight);
  if (r instanceof THREE.WebGLRenderer) (viewer as ThreeViewer).render(r);
  else (viewer as ThreeGpuViewer).render(r);
  const bytes = new Uint8Array(16 * 16 * 4);
  if (r instanceof THREE.WebGLRenderer)
    r.readRenderTargetPixels(target, 0, 0, 16, 16, bytes);
  else {
    const pixels = await r.readRenderTargetPixelsAsync(target, 0, 0, 16, 16);
    const stride = pixels.length / 16;
    for (let y = 0; y < 16; y++)
      bytes.set(pixels.subarray(y * stride, y * stride + 64), (15 - y) * 64);
  }
  map.texture = previous;
  map.dispose();
  receiving.dispose();
  geometry.dispose();
  material.dispose();
  sun.shadow.dispose();
  target.dispose();
  await r.dispose();
  return Array.from(bytes.filter((_, i) => i % 4 === 0));
}
async function probe(backend: "webgl" | "webgpu") {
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
        upstream: await reference(backend === "webgpu", focus),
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
      reference: await reference(backend === "webgpu"),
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
