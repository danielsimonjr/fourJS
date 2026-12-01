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
import * as T from "three/webgpu";
import { Fn, storage, texture3D, instanceIndex, uvec3, uint } from "three/tsl";
import { VXGIVolume } from "three/addons/lighting/vxgi/VXGIVolume.js";

async function probe(gpu: boolean) {
  registerGlShadowAtlas();
  registerStandardPipeline();
  registerShadowPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  const scene = new Scene(),
    upstream = new T.Scene();
  const geometry = planeGeometry({ width: 1.8, height: 1.8 }),
    geo = new T.PlaneGeometry(1.8, 1.8);
  const black = new UnlitMaterial({ shadowSide: "double" }),
    depth = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const white = new StandardMaterial(),
    diffuse = new T.MeshStandardMaterial(),
    catcher = new ShadowMaterial();
  const receiver = new Mesh(geometry, white),
    block = new Mesh(geometry, black),
    shaded = new Mesh(geometry, catcher);
  receiver.castShadow = false;
  shaded.castShadow = false;
  const receiverRef = new T.Mesh(geo, diffuse),
    blockRef = new T.Mesh(geo, depth);
  receiverRef.receiveShadow = true;
  blockRef.castShadow = true;
  block.position.set(-0.35, 0.28, 0.55);
  blockRef.position.set(-0.35, 0.28, 0.55);
  block.scale.set(0.42, 0.32, 1);
  blockRef.scale.set(0.42, 0.32, 1);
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
  const sr = new T.DirectionalLight(0xff0000),
    pr = new T.PointLight(0x00ff00, 1, 0, 0),
    tr = new T.SpotLight(0x0000ff, 1, 0, 0.8, 0.125, 0);
  for (const light of [sun, point, spot]) {
    light.position.set(0, 0, 2);
    scene.add(light);
  }
  for (const light of [sr, pr, tr]) {
    light.position.set(0, 0, 2);
    light.castShadow = true;
    light.shadow.mapSize.set(64, 64);
    light.shadow.camera.near = 0.1;
    light.shadow.camera.far = 5;
    light.shadow.camera.updateProjectionMatrix();
    upstream.add(light);
  }
  Object.assign(sr.shadow.camera, {
    left: -1.4,
    right: 1.4,
    bottom: -1.4,
    top: 1.4,
  });
  sr.shadow.camera.updateProjectionMatrix();
  scene.add(receiver, block, shaded);
  upstream.add(receiverRef, blockRef, sr.target, tr.target);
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
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  rc.position.z = 2;
  const refTarget = new T.RenderTarget(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 }),
    volume = new VXGIVolume(16);
  try {
    await r.initialize({ canvas: document.createElement("canvas") });
    r.resize(32, 32);
    await ref.init();
    ref.setSize(32, 32);
    ref.shadowMap.enabled = true;
    ref.shadowMap.type = T.BasicShadowMap;
    ref.setRenderTarget(refTarget);
    ref.render(upstream, rc);
    const maps = await captureVoxelShadowMaps(r, () => {
      resolveWorldTransforms(scene);
      r.render(scene, [createFullscreenViewport(cam)], undefined, target);
    });
    // A map-only occluder distinguishes shadow-map comparisons from voxel cone visibility.
    block.visible = shaded.visible = blockRef.visible = false;
    const native = createSceneVoxelVolume(scene, {
      resolution: 16,
      bounds: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
      shadowMaps: maps,
    });
    volume.bounds.set(new T.Vector3(-1, -1, -1), new T.Vector3(1, 1, 1));
    volume.bounces = 0;
    volume.update(ref, upstream);
    const field = native.radiance![0],
      count = field.width * field.height * field.depth;
    const result = new T.StorageBufferAttribute(count, 4),
      out = storage(result, "vec4", count);
    const kernel = Fn(() => {
      const coord = uvec3(
        instanceIndex.mod(uint(field.width)),
        instanceIndex.div(uint(field.width)).mod(uint(field.height)),
        instanceIndex.div(uint(field.width * field.height)),
      );
      out
        .element(instanceIndex)
        .assign(texture3D(volume.radianceTexture).load(coord).level(uint(0)));
    })().compute(count);
    await ref.compute(kernel);
    const expected = new Float32Array(await ref.getArrayBufferAsync(result));
    result.dispose();
    kernel.dispose();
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
    refTarget.dispose();
    volume.dispose();
    target.dispose();
    geometry.dispose();
    geo.dispose();
    white.dispose();
    black.dispose();
    depth.dispose();
    diffuse.dispose();
    catcher.dispose();
    for (const l of [sr, pr, tr]) l.shadow.dispose();
    r.dispose();
    await ref.dispose();
  }
}
declare global {
  interface Window {
    voxelShadowProbe: typeof probe;
  }
}
window.voxelShadowProbe = probe;
document.body.dataset.voxelShadow = "ready";
