import { expect, it } from "vitest";
import { liveMaterialCount } from "@fourjs/materials";
import { liveTextureCount } from "@fourjs/render";
import * as F from "../src/compat/three.js";
import * as GPU from "../src/compat/webgpu.js";

const counts = () => [liveMaterialCount(), liveTextureCount()];
const pixel = () => new F.DataTexture(Uint8Array.of(200, 150, 10, 255), 1, 1);

it("updates radial reference and distances together and preserves the last valid graph after failed edits", () => {
  const before = counts();
  const surface = new F.MeshDistanceMaterial();
  expect(surface.isMeshDistanceMaterial).toBe(true);
  const graph = surface.native;
  expect([...graph.getUniform("distanceRange")]).toEqual([0.5, 500]);
  const origin = new F.Vector3(4, 1, 5);
  surface.setValues({
    referencePosition: origin,
    nearDistance: 600,
    farDistance: 2000,
  });
  expect(surface.native).toBe(graph);
  origin.z = 30;
  expect([...graph.getUniform("referencePosition")]).toEqual([4, 1, 5]);
  const restored = new F.MaterialLoader().parse(surface.toJSON());
  expect(restored).toBeInstanceOf(GPU.MeshDistanceMaterial);
  expect(restored.referencePosition.toArray()).toEqual([4, 1, 5]);
  expect([...restored.native.getUniform("distanceRange")]).toEqual([600, 2000]);
  const copy = restored.clone();
  copy.referencePosition.y = 3;
  expect([...copy.native.getUniform("referencePosition")]).toEqual([4, 3, 5]);
  expect(restored.referencePosition.y).toBe(1);
  for (const options of [
    { nearDistance: -1 },
    { farDistance: 1e66 },
    { referencePosition: new F.Vector3(0, NaN, 0) },
    { nearDistance: 1, farDistance: 1 + 1e-12 },
  ])
    expect(() => surface.setValues(options)).toThrow();
  surface.farDistance = 0;
  expect(() => surface.native).toThrow();
  expect(() => surface.toJSON()).toThrow();
  expect([...graph.getUniform("distanceRange")]).toEqual([600, 2000]);
  surface.farDistance = 3000;
  expect(surface.native).toBe(graph);
  expect([...graph.getUniform("distanceRange")]).toEqual([600, 3000]);
  for (const item of [surface, restored, copy]) item.dispose();
  expect(counts()).toEqual(before);
});

it("edits a capture tint without rebuilding, refreshes alpha and color variants and validates texture ownership", () => {
  const before = counts();
  const capture = pixel();
  const view = new F.MeshMatcapMaterial({ matcap: capture, color: 0xff00ff });
  expect(view.isMeshMatcapMaterial).toBe(true);
  const graph = view.native;
  expect([...graph.getUniform("tint")]).toEqual([1, 0, 1, 1]);
  view.color.setRGB(0.25, 0.5, 1);
  expect(view.native).toBe(graph);
  expect([...graph.getUniform("tint")]).toEqual([0.25, 0.5, 1, 1]);
  view.setValues({
    alphaMap: capture,
    alphaTest: 0.25,
    alphaHash: true,
    vertexColors: true,
    flatShading: true,
  });
  const second = view.native;
  expect(second).not.toBe(graph);
  expect(graph.disposed).toBe(true);
  expect(() => (view.alphaHash = 1)).toThrow();
  expect(() => (view.alphaTest = -0.1)).toThrow();
  expect(() => (view.vertexColors = "yes")).toThrow();
  expect(view.native).toBe(second);
  const copy = view.clone();
  copy.color.setHex(0xff0000);
  expect(view.color.g).toBe(0.5);
  expect(copy.matcap).toBe(capture);
  expect(copy.vertexColors).toBe(true);
  expect(copy.alphaTest).toBe(0.25);
  expect(copy.alphaHash).toBe(true);
  copy.dispose();
  view.dispose();
  expect(capture.disposed).toBe(false);
  capture.dispose();
  expect(() => view.native).toThrow(/live texture/);
  view.setValues({
    matcap: null,
    alphaMap: null,
    map: null,
    vertexColors: false,
    alphaHash: false,
    alphaTest: 0,
  });
  expect(view.native.disposed).toBe(false);
  view.dispose();
  expect(counts()).toEqual(before);
});

it.each([F.MeshMatcapMaterial, F.MeshDistanceMaterial])(
  "round trips shared byte maps and displacement through %s and ObjectLoader",
  (Constructor) => {
    const before = counts();
    const map = pixel();
    const options = {
      map,
      alphaMap: map,
      alphaTest: 0.3,
      displacementMap: map,
      displacementBias: 2,
    };
    const isCapture = Constructor === F.MeshMatcapMaterial;
    if (isCapture)
      Object.assign(options, {
        matcap: map,
        normalMap: map,
        color: 0x88ccff,
        normalScale: new F.Vector2(0.25, 0.5),
      });
    const source = new Constructor(options);
    const data = source.toJSON();
    expect(data.textures).toHaveLength(1);
    expect(data.images).toHaveLength(1);
    const loader = new F.MaterialLoader();
    const view = loader.setTextures({ [map.uuid]: map }).parse(data);
    expect(view.map).toBe(map);
    expect(view.alphaMap).toBe(map);
    const geometry = new F.BoxGeometry();
    const mesh = new F.Mesh(geometry, source);
    const restored = new F.ObjectLoader().parse(mesh.toJSON());
    expect(restored.material).toBeInstanceOf(Constructor);
    const loaded = restored.material;
    expect(loaded.map).toBe(loaded.alphaMap);
    expect(loaded.map).toBe(loaded.displacementMap);
    expect(loaded.map).not.toBe(map);
    expect(loaded.alphaTest).toBe(0.3);
    expect([...loaded.native.getUniform("displacement")]).toEqual([1, 2]);
    if (isCapture) {
      expect(loaded.matcap).toBe(loaded.normalMap);
      expect(loaded.matcap).toBe(loaded.map);
      expect(loaded.color.getHex()).toBe(0x88ccff);
      expect([...loaded.native.getUniform("normalScale")]).toEqual([0.25, 0.5]);
    }
    for (const object of [restored, mesh]) {
      object.native.dispose();
      object.geometry.dispose();
      object.material.dispose();
    }
    loaded.map.dispose();
    view.dispose();
    map.dispose();
    expect(counts()).toEqual(before);
  },
);

it("rejects unsupported capture maps and malformed radial metadata during import", () => {
  const load = (type, fields) =>
    new F.MaterialLoader().parse({ type, ...fields });
  expect(() => load("MeshBasicMaterial", { matcap: "unknown" })).toThrow();
  expect(() => load("MeshMatcapMaterial", { matcap: "unknown" })).toThrow();
  expect(() =>
    load("MeshDistanceMaterial", { referencePosition: [1, 2] }),
  ).toThrow();
  expect(() =>
    load("MeshDistanceMaterial", { nearDistance: 5, farDistance: 1 }),
  ).toThrow();
  expect(() => load("MeshDistanceMaterial", { color: 0 })).toThrow();
});
