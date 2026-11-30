import * as T from "three/webgpu";
import { texture, uv, vec2, float } from "three/tsl";
import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: true,
  });
  await ref.init();
  const textureData = Uint8Array.of(
    255,
    0,
    0,
    255,
    0,
    255,
    0,
    255,
    0,
    0,
    255,
    255,
    255,
    255,
    0,
    255,
  );
  const map = new T.DataTexture(textureData, 2, 2);
  map.magFilter = map.minFilter = T.NearestFilter;
  map.needsUpdate = true;
  map.channel = 1;
  map.rotation = Math.PI / 2;
  map.center.set(0.5, 0.5);
  const geometry = new T.BufferGeometry().copy(new T.PlaneGeometry(2, 2)),
    basic = new T.MeshBasicNodeMaterial();
  for (const [name, point] of [
    ["uv", [0.25, 0.25]],
    ["uv1", [0.25, 0.75]],
  ] as const)
    geometry.setAttribute(
      name,
      new T.Float32BufferAttribute(
        Array.from({ length: 4 }, () => [...point]).flat(),
        2,
      ),
    );
  const scene = new T.Scene().add(new T.Mesh(geometry, basic)),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10),
    refTarget = new T.RenderTarget(1, 1);
  camera.position.z = 2;
  refTarget.texture.colorSpace = T.NoColorSpace;
  const target = new RenderTarget({ width: 1, height: 1 }),
    c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  c.position.z = 2;
  const rows: { expected: number[]; actual: number[] }[] = [];
  try {
    for (const expr of [
      texture(map),
      texture(map, uv()),
      texture(map, vec2(0.25, 0.75)).level(float(0)),
      texture(map, vec2(0.75, 0.25)).grad(vec2(0, 0), vec2(0, 0)),
    ]) {
      basic.colorNode = expr;
      basic.needsUpdate = true;
      ref.setRenderTarget(refTarget);
      ref.render(scene, camera);
      const expected = Array.from(
        await ref.readRenderTargetPixelsAsync(refTarget, 0, 0, 1, 1),
      ).slice(0, 4);
      const imported = parseThreeObject(scene.toJSON());
      try {
        resolveWorldTransforms(imported.root);
        native.render(
          imported.root,
          [createFullscreenViewport(c)],
          undefined,
          target,
        );
        rows.push({
          expected,
          actual: Array.from(
            new Uint8Array(await native.readPixels(target)),
          ).slice(0, 4),
        });
      } finally {
        imported.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    geometry.dispose();
    basic.dispose();
    map.dispose();
    refTarget.dispose();
    await ref.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    threeTextureNodes: typeof probe;
  }
}
window.threeTextureNodes = probe;
document.body.dataset.threeTextureNodes = "ready";
