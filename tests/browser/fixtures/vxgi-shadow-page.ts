import { planeGeometry } from "@fourjs/geometry";
import {
  StandardMaterial,
  UnlitMaterial,
  ShadowMaterial,
} from "@fourjs/materials";
import { Box3, Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget, captureVoxelShadowMaps } from "@fourjs/render";
import {
  WebglRenderer,
  registerGlShadowAtlas,
  registerStandardPipeline,
  registerShadowPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  DirectionalLight,
  SpotLight,
  PointLight,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { createSceneVoxelVolume } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/vxgi-shadow-page.json" with { type: "json" };

async function probe(gpu: boolean) {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  registerGlShadowAtlas();
  registerStandardPipeline();
  registerShadowPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const scene = new Scene();
  const geometry = planeGeometry({ width: 1.8, height: 1.8 });
  const black = new UnlitMaterial({ shadowSide: "double" });
  const white = new StandardMaterial(),
    catcher = new ShadowMaterial();
  const receiver = new Mesh(geometry, white),
    block = new Mesh(geometry, black),
    shaded = new Mesh(geometry, catcher);
  receiver.castShadow = false;
  shaded.castShadow = false;
  block.position.set(-0.35, 0.28, 0.55);
  block.scale.set(0.42, 0.32, 1);
  const cfg = { mapSize: 64, near: 0.1, far: 5, bias: 0 };
  const sun = new DirectionalLight({
      color: [1, 0, 0],
      castShadow: true,
      shadow: { ...cfg, extent: 1.4 },
    }),
    point = new PointLight({
      color: [0, 1, 0],
      castShadow: true,
      decay: 0,
      shadow: cfg,
    }),
    spot = new SpotLight({
      color: [0, 0, 1],
      castShadow: true,
      decay: 0,
      innerConeAngle: 0.7,
      outerConeAngle: 0.8,
      shadow: cfg,
    });
  for (const light of [sun, point, spot]) {
    light.position.set(0, 0, 2);
    scene.add(light);
  }
  scene.add(receiver, block, shaded);
  const cam = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 5,
  });
  cam.position.z = 2;
  scene.add(cam);
  const target = new RenderTarget({ width: 32, height: 32 });
  try {
    await r.initialize({ canvas: document.createElement("canvas") });
    r.resize(32, 32);
    const maps = await captureVoxelShadowMaps(r, () => {
      resolveWorldTransforms(scene);
      r.render(scene, [createFullscreenViewport(cam)], undefined, target);
    });
    // A map-only occluder distinguishes shadow-map comparisons from voxel cone visibility.
    block.visible = shaded.visible = false;
    const native = createSceneVoxelVolume(scene, {
      resolution: 16,
      bounds: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
      shadowMaps: maps,
    });
    const field = native.radiance![0];
    const expected = r187("expected");
    const shadowed = [0, 0, 0],
      lit = [0, 0, 0],
      error = [0, 0, 0];
    for (let j = 0; j < field.data.length; j += 4)
      if (field.data[j + 3] > 0.1)
        for (let c = 0; c < 3; c++) {
          if (expected[j + c] < 0.001) shadowed[c]++;
          else lit[c]++;
          error[c] = Math.max(
            error[c],
            Math.abs(field.data[j + c] - expected[j + c]),
          );
        }
    return {
      error,
      shadowed,
      lit,

      sampled: [sun, point, spot].map((l) => [
        maps(l, new Vector3(-0.35, 0.28, 0.18)),
        maps(l, new Vector3(0.7, -0.5, 0.18)),
      ]),
    };
  } finally {
    target.dispose();
    geometry.dispose();
    white.dispose();
    black.dispose();
    catcher.dispose();
    r.dispose();
  }
}
declare global {
  interface Window {
    voxelShadowProbe: typeof probe;
  }
}
window.voxelShadowProbe = probe;
document.body.dataset.voxelShadow = "ready";
