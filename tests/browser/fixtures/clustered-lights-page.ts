import { StandardMaterial } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget, ClusteredLambertMaterial } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  DirectionalLight,
  SpotLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerStandardPipeline,
  registerGlStandardLightClusters,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
  registerWebgpuStandardLightClusters,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/clustered-lights-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean, pbr = false, parallel = false) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${pbr} ${parallel}`,
  );
  registerStandardPipeline();
  if (pbr) {
    registerGlStandardLightClusters();
    registerWebgpuStandardLightClusters();
  }
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const width = 64,
    height = 16;
  r.resize(width, height);
  const c =
    pbr && !parallel
      ? new PerspectiveCamera({
          fieldOfView: 2 * Math.atan(1 / 6),
          aspect: 4,
          near: 0.1,
          far: 10,
        })
      : new OrthographicCamera({
          left: -2,
          right: 2,
          bottom: -0.5,
          top: 0.5,
          near: 0.1,
          far: 10,
        });
  c.position.set(0, 0, 3);
  const target = new RenderTarget({ width, height }),
    scene = new Scene();
  const mat = new ClusteredLambertMaterial({
    columns: 16,
    rows: 4,
    slices: 12,
    capacity: 8,
  });
  const geom = planeGeometry({ width: 4, height: 1 }),
    standard = new StandardMaterial({ metalness: 0.55, roughness: 0.4 });
  const nativeMesh = new Mesh(geom, pbr ? standard : mat);
  const sun = new DirectionalLight({
    intensity: 0,
    castShadow: false,
    shadow: { mapSize: 32 },
  });
  if (pbr) {
    scene.add(sun);
    nativeMesh.receiveShadow = true;
  }
  scene.add(nativeMesh);
  const lights = [];
  for (let i = 0; i < 24; i++) {
    const channel = i < 12 ? i : i + 1;
    const color: [number, number, number] = [
      +(channel % 3 === 0),
      +(channel % 3 === 1),
      +(channel % 3 === 2),
    ];
    const options = { color, intensity: 0.016, range: 0.43, decay: 2 };
    const spot = i % 3 === 2;
    const light = spot
      ? new SpotLight({ ...options, outerConeAngle: 0.9, innerConeAngle: 0.6 })
      : new PointLight(options);
    const z = i < 12 ? 0.2 : -3.8;
    light.position.set(-1.8 + (i % 12) * 0.32, 0, z);
    scene.add(light);
    lights.push(light);
  }
  try {
    const frames = [];
    for (let frame = 0; frame < 3; frame++) {
      sun.castShadow = frame === 1;
      if (pbr) {
        standard.metalness = frame === 1 ? 0.15 : 0.55;
        standard.roughness = frame === 1 ? 0.75 : 0.4;
      }
      if (frame) {
        lights[10].position.set(lights[10].position.x, 0.45, 0.2);
      }
      if (frame === 2) {
        nativeMesh.position.set(0, 0, -4);
      }
      resolveWorldTransforms(scene);
      if (!pbr) mat.updateFromScene(scene, c);
      r.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 0] }],
        undefined,
        target,
      );
      const pixels = new Uint8Array(await r.readPixels(target)),
        expected = new Uint8Array(width * height * 4);
      expected.set(r187("expected"));
      let error = 0;
      for (let i = 0; i < pixels.length; i++)
        error = Math.max(error, Math.abs(pixels[i] - expected[i]));
      frames.push({
        error,
        lateGreen: pixels[(8 * width + 54) * 4 + 1],
        lateBlue:
          pixels[
            (8 * width + (pbr && !parallel && frame === 2 ? 41 : 54)) * 4 + 2
          ],
      });
    }
    if (pbr) {
      nativeMesh.position.set(0, 0, 0);
      nativeMesh.layers = 3;
      for (const [index, light] of lights.entries()) {
        const mask = index < 8 ? 3 : index % 2 === 0 ? 1 : 2;
        light.layers = mask;
      }
      const viewCameras = [-1, 1].map((x) => {
        const camera = new PerspectiveCamera({
          fieldOfView: 2 * Math.atan(1 / 6),
          aspect: 2,
          near: 0.1,
          far: 10,
        });
        camera.position.set(x, 0, 3);
        return camera;
      });
      const views = viewCameras.map((camera, i) => ({
        ...createFullscreenViewport(camera, String(i)),
        normalized: false,
        x: i * 32,
        y: 0,
        width: 32,
        height: 16,
        layerMask: i + 1,
        clearColor: [0, 0, 0, 0] as [number, number, number, number],
      }));
      resolveWorldTransforms(scene);
      r.render(scene, views, undefined, target);
      const pixels = new Uint8Array(await r.readPixels(target)),
        expected = new Uint8Array(width * height * 4);
      expected.set(r187("expected"));
      frames.push({
        error: Math.max(...pixels.map((v, i) => Math.abs(v - expected[i]))),
        lateGreen: 0,
        lateBlue: 0,
      });
      for (const light of lights) light.visible = false;
      r.render(scene, views, undefined, target);
      const dark = new Uint8Array(await r.readPixels(target));
      frames.push({
        error: Math.max(...dark.filter((_, i) => i % 4 !== 3)),
        lateGreen: 0,
        lateBlue: 0,
      });
    }
    return frames;
  } finally {
    mat.dispose();
    standard.dispose();
    geom.dispose();
    target.dispose();
    r.dispose();
  }
}
declare global {
  interface Window {
    clusteredLightingProbe: typeof probe;
  }
}
window.clusteredLightingProbe = probe;
document.body.dataset["clustered"] = "ready";
