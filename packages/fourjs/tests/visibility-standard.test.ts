import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial, ToonMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import { WebgpuVisibilityPass } from "../src/webgpu-visibility-pass.js";
import { writeVisibilityStandard } from "../src/visibility-standard.js";

it("packs native surface factors, full map variants and UV transforms for the same draws", async () => {
  const gpu = createRecordingGpu(),
    r = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => r.initialize({ canvas: gpu.canvas }));
  const target = new RenderTarget({ width: 16, height: 16 }),
    camera = new PerspectiveCamera(),
    pass = new WebgpuVisibilityPass(r);
  const tex = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(80, 100, 150, 255),
    role: "data",
  });
  const mat = new StandardMaterial({
    baseColor: [0.5, 0.6, 0.7, 1],
    roughness: 0.5,
    metalness: 0.85,
    alphaCutoff: 0.4,
    clearcoat: 0.5,
    clearcoatNormalScale: 0.8,
    clearcoatNormalScaleY: -0.25,
    normalScaleY: 0,
    ior: 1.6,
  });
  const g = planeGeometry(),
    source = new Mesh(g, mat);
  pass.render(target, camera, [{ source }]);
  mat.map = tex;
  for (const field of [
    "metalRoughnessMap",
    "emissiveMap",
    "normalMap",
    "occlusionMap",
    "specularIntensityMap",
    "specularColorMap",
    "clearcoatMap",
    "clearcoatRoughnessMap",
    "clearcoatNormalMap",
    "sheenColorMap",
    "sheenRoughnessMap",
    "diffuseRoughnessMap",
  ] as const)
    mat[field] = tex;
  mat.setTextureTransform("map", { texCoord: 1, offset: [0.5, 0.25] });
  g.uvs1 = g.uvs!.slice();
  g.tangents = Float32Array.from({ length: g.vertexCount * 4 }, (_, i) =>
    i % 4 === 3 ? 1 : 0,
  );
  pass.render(target, camera, [{ source }]);
  const pipelines = gpu.countOf("device.createRenderPipeline");
  pass.render(target, camera, [{ source }]);
  expect(gpu.countOf("device.createRenderPipeline")).toBe(pipelines);
  const p = new Float32Array(236);
  writeVisibilityStandard(p, mat);
  expect(p[87]).toBe(0);
  expect(p[95]).toBe(-0.25);
  expect(p[52]).toBeCloseTo(0.85);
  expect(p[53]).toBe(0.5);
  expect(p[54]).toBeCloseTo(0.4);
  expect(p[74]).toBe(0.5);
  expect(p[75]).toBe(1);
  const otherTarget = new RenderTarget({ width: 1, height: 1 });
  mat.normalMap = otherTarget.colorTexture;
  pass.render(target, camera, [{ source }]);
  mat.normalMap = target.colorTexture;
  pass.render(target, camera, [{ source }]);
  otherTarget.dispose();
  mat.normalMap = otherTarget.colorTexture;
  pass.render(target, camera, [{ source }]);
  mat.normalMap = null;
  mat.map = null;
  mat.unlit = true;
  pass.render(target, camera, [{ source }]);
  for (const field of [
    "iridescence",
    "transmission",
    "diffuseTransmission",
    "anisotropy",
  ] as const) {
    mat[field] = 0.5;
    expect(() => pass.render(target, camera, [{ source }])).toThrow();
    mat[field] = 0;
  }
  const toon = new ToonMaterial();
  expect(() =>
    pass.render(target, camera, [{ source: new Mesh(g, toon) }]),
  ).toThrow(/forward renderer/);
  toon.dispose();
  pass.dispose();
  target.dispose();
  g.dispose();
  mat.dispose();
  tex.dispose();
  r.dispose();
});
