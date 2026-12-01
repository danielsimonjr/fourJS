import { expect, it } from "vitest";
import * as T from "three";
import { collectSceneTriangles } from "three/addons/lighting/vxgi/VXGISceneCollector.js";
import { BufferGeometry } from "@fourjs/geometry";
import { Box3, Vector3 } from "@fourjs/math";
import {
  UnlitMaterial,
  StandardMaterial,
  LitMaterial,
} from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { Scene, Group } from "@fourjs/scene";
import { collectVoxelSceneTriangles } from "../src/voxel-scene.js";
import { createSceneVoxelVolume } from "../src/scene-voxel-volume.js";
const positions = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0);
const indices = Uint16Array.of(0, 1, 2, 2, 1, 3);
const geometry = () =>
  new BufferGeometry({
    positions,
    indices,
    uvs: Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1),
  });
it("matches the r187 collector on grouped textured surfaces, transformed parents and excluded triangles", () => {
  const scene = new Scene(),
    ref = new T.Scene(),
    group = new Group(),
    rg = new T.Group();
  scene.add(group);
  ref.add(rg);
  group.position.set(1, 2, 3);
  rg.position.set(1, 2, 3);
  group.scale.set(2, 1, 1);
  rg.scale.set(2, 1, 1);
  const g = geometry(),
    g2 = new T.BufferGeometry()
      .setIndex(new T.BufferAttribute(indices, 1))
      .setAttribute("position", new T.BufferAttribute(positions, 3))
      .setAttribute("uv", new T.BufferAttribute(g.uvs, 2));
  for (const [i, slot] of [
    [0, 0],
    [3, 1],
  ]) {
    g.addGroup(i, 3, slot);
    g2.addGroup(i, 3, slot);
  }
  const bytes = Uint8Array.of(128, 64, 32, 255, 192, 128, 96, 255);
  const texture = new Texture({
      width: 2,
      height: 1,
      data: bytes,
      colorSpace: "srgb",
    }),
    t = new T.DataTexture(bytes, 2, 1);
  t.colorSpace = T.SRGBColorSpace;
  const native = [
    new UnlitMaterial({ color: [0.5, 1, 0.25, 1], map: texture }),
    new StandardMaterial({
      baseColor: [0.75, 0.25, 1, 1],
      emissive: [1.5, 0.5, 0.25],
      emissiveMap: texture,
      side: "double",
    }),
  ];
  const material = [
    new T.MeshBasicMaterial({ color: new T.Color(0.5, 1, 0.25), map: t }),
    new T.MeshStandardMaterial({
      color: new T.Color(0.75, 0.25, 1),
      emissive: new T.Color(1.5, 0.5, 0.25),
      emissiveMap: t,
      side: T.DoubleSide,
    }),
  ];
  const mesh = new Mesh(g, native);
  group.add(mesh);
  rg.add(new T.Mesh(g2, material));
  ref.updateMatrixWorld();
  const oracle = collectSceneTriangles(ref, {
    bounds: new T.Box3(new T.Vector3(-10, -10, -10), new T.Vector3(10, 10, 10)),
    layers: new T.Layers(),
    exclude: new Set(),
    subVoxelSize: 1,
    maxEdge: 100,
    minOpacity: 0.1,
  });
  const ours = collectVoxelSceneTriangles(scene);
  expect(ours.length).toBe(oracle.count);
  for (const [i, triangle] of ours.entries()) {
    const record = [
      ...triangle.vertices.flatMap((v) => [v.x, v.y, v.z, 0]),
      ...triangle.albedo,
      triangle.side === "double" ? 2 : 0,
      ...triangle.emissive,
      0,
    ];
    for (const [j, value] of record.entries())
      expect(value).toBeCloseTo(oracle.data[20 * i + j], 6);
  }
  expect(
    collectVoxelSceneTriangles(scene, { exclude: new Set([mesh]) }),
  ).toEqual([]);
  expect(collectVoxelSceneTriangles(scene, { layers: 2 })).toEqual([]);
  group.visible = false;
  expect(collectVoxelSceneTriangles(scene)).toEqual([]);
});

it("samples transformed secondary UVs, wraps both directions and applies alpha cutouts", () => {
  const g = geometry();
  g.uvs1 = Float32Array.of(1.75, -0.5, 1.75, -0.5, 1.75, -0.5, 1.75, -0.5);
  const tex = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(255, 0, 0, 128, 0, 255, 0, 255),
    wrapS: "mirrored-repeat",
    wrapT: "repeat",
  });
  const mat = new StandardMaterial({ map: tex, alphaCutoff: 0.6 });
  mat.setTextureTransform("map", { texCoord: 1 });
  const mesh = new Mesh(g, mat);
  expect(collectVoxelSceneTriangles(mesh)).toEqual([]);
  mat.alphaCutoff = 0.1;
  expect(collectVoxelSceneTriangles(mesh)[0].albedo).toEqual([1, 0, 0]);
  mat.visible = false;
  expect(collectVoxelSceneTriangles(mesh)).toEqual([]);
});

it("handles draw ranges, non-indexed lit meshes, opacity, implicit empty bounds and grid limits", () => {
  const g = new BufferGeometry({
    positions: Float32Array.of(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
    ),
  });
  const m = new LitMaterial({ transparent: true, opacity: 0.05 }),
    mesh = new Mesh(g, m);
  expect(collectVoxelSceneTriangles(mesh)).toEqual([]);
  m.opacity = 1;
  expect(collectVoxelSceneTriangles(mesh)).toHaveLength(1);
  g.setDrawRange(0, 3);
  expect(collectVoxelSceneTriangles(mesh)).toEqual([]);
  const empty = createSceneVoxelVolume(mesh);
  expect(empty.opacity[0].data.some((x) => x > 0)).toBe(false);
  for (const res of [7, 129, NaN])
    expect(() => createSceneVoxelVolume(mesh, { resolution: res })).toThrow(
      /resolution/,
    );
  expect(() => collectVoxelSceneTriangles(mesh, { minOpacity: 2 })).toThrow(
    /minOpacity/,
  );
  expect(() =>
    createSceneVoxelVolume(mesh, {
      bounds: new Box3(new Vector3(), new Vector3()),
    }),
  ).toThrow(/bounds/);
  g.setDrawRange(3, 3);
  const v = createSceneVoxelVolume(mesh, { resolution: 16 });
  expect(v.opacity.map((l) => [l.width, l.height, l.depth])).toEqual([
    [2, 18, 18],
    [1, 9, 9],
  ]);
  expect(v.opacity[0].data.some((x) => x === 1)).toBe(true);
});
