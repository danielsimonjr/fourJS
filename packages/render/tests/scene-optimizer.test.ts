import { expect, it, vi } from "vitest";
import {
  BufferGeometry,
  planeGeometry,
  BufferAttribute,
} from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Group, LOD, Scene } from "@fourjs/scene";
import {
  BatchedMesh,
  buildRenderList,
  ClippingGroup,
  Mesh,
  SceneOptimizer,
  Renderable,
} from "../src/index.js";
const geom = () =>
  new BufferGeometry({
    positions: Float32Array.of(
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      1,
      1,
      0,
      0,
      1,
      0,
    ),
  });
it("extracts unaligned overlapping groups and restores every source on disposal", () => {
  for (const indexed of [false, true]) {
    const scene = new Scene(),
      g = geom(),
      m = new UnlitMaterial(),
      n = new UnlitMaterial({ side: "double" }),
      a = new Mesh(g, [m, n]),
      b = new Mesh(g, [m, n]);
    if (indexed) g.indices = Uint16Array.from([0, 1, 2, 3, 4, 5]);
    g.setDrawRange(1, 5);
    g.addGroup(1, 3, 0);
    g.addGroup(1, 3, 0);
    g.addGroup(0, 5, 1);
    g.addGroup(0, 6, 9);
    g.addGroup(6, 0, 0);
    scene.add(a, b);
    b.position.x = 2;
    const o = new SceneOptimizer(scene);
    expect(o.toBatchedMesh()).toBe(scene);
    expect(o.toBatchedMesh()).toBe(scene);
    expect(o.batches.map((v) => v.instanceCount)).toEqual([2, 1, 2, 1]);
    expect(o.batches[0].geometryCount).toBe(1);
    expect(Array.from(o.batches[0].geometry.indices!)).toEqual([
      1, 2, 3, 7, 8, 9,
    ]);
    expect([a.layers, b.layers]).toEqual([0, 0]);
    const packed = o.batches[0].geometry;
    o.dispose();
    o.dispose();
    expect(packed.disposed).toBe(true);
    expect(g.disposed || m.disposed || n.disposed).toBe(false);
    expect([a.layers, b.layers]).toEqual([1, 1]);
    expect(scene.children).toEqual([a, b]);
    expect(a.children).toHaveLength(0);
  }
});
it("retains unsupported draws and honors ordering barriers, stream layouts and shadow state", () => {
  const s = new Scene(),
    g = geom(),
    m = new UnlitMaterial(),
    a = new Mesh(g, m),
    b = new Mesh(g, m),
    clip = new ClippingGroup(),
    lod = new LOD(),
    hidden = new Group();
  hidden.visible = false;
  hidden.add(new Mesh(g, m));
  clip.add(new Mesh(g, m));
  const custom = geom();
  new BufferAttribute(new Float32Array(6), 1).attach(custom, "amount");
  const attr = new Mesh(custom, m),
    child = new Mesh(g, m);
  child.add(new Group());
  const x = new Mesh(g, new UnlitMaterial({ transparent: true })),
    singleton = new Mesh(g, m),
    different = new Mesh(planeGeometry(), m),
    shadow = new Mesh(g, m);
  shadow.castShadow = false;
  s.add(
    a,
    b,
    clip,
    lod,
    hidden,
    attr,
    child,
    x,
    singleton,
    different,
    shadow,
    new Renderable(g, m),
  );
  const o = new SceneOptimizer(s);
  o.toBatchedMesh();
  expect(o.batches).toHaveLength(1);
  expect(o.batches[0].instanceCount).toBe(2);
  for (const v of [attr, child, x, singleton, different, shadow])
    expect(v.layers).toBe(1);
  o.dispose();
});
it("rolls back partial construction without removing original geometry", () => {
  const s = new Scene(),
    m = new UnlitMaterial(),
    g = geom();
  const a = new Mesh(g, m),
    b = new Mesh(g, m);
  s.add(a, b);
  const optimizer = new SceneOptimizer(s);
  const fail = vi
    .spyOn(BatchedMesh.prototype, "setMatrixAt")
    .mockImplementationOnce(() => {
      throw Error("failed");
    });
  try {
    expect(() => optimizer.toBatchedMesh()).toThrow("failed");
  } finally {
    fail.mockRestore();
  }
  expect(optimizer.batches).toHaveLength(0);
  expect(a.layers).toBe(1);
  expect(g.disposed).toBe(false);
  optimizer.toBatchedMesh();
  expect(optimizer.batches).toHaveLength(1);
  optimizer.dispose();
});

it("bakes compatible tints and per-vertex colors, preserving reflected winding and material ownership", () => {
  const scene = new Scene(),
    g = geom(),
    red = new UnlitMaterial({ color: [0.8, 0.5, 0.25, 1], vertexColors: true }),
    green = new UnlitMaterial({ color: [0.2, 1, 0.5, 1] });
  g.colors = new Float32Array(g.vertexCount * 4).fill(0.5);
  const a = new Mesh(g, red),
    b = new Mesh(g, green);
  b.scale.x = -1;
  scene.add(a, b);
  const opt = new SceneOptimizer(scene);
  opt.toBatchedMesh();
  const batch = opt.batches[0],
    colors = batch.geometry.colors!;
  expect(Array.from(colors.slice(0, 3))).toEqual(
    Array.from(Float32Array.of(0.4, 0.25, 0.125)),
  );
  expect(
    Array.from(colors.slice(g.vertexCount * 4, g.vertexCount * 4 + 3)),
  ).toEqual(Array.from(Float32Array.of(0.2, 1, 0.5)));
  expect(Array.from(batch.geometry.indices!.slice(6, 9))).toEqual([6, 8, 7]);
  const derived = batch.material;
  opt.dispose();
  expect(derived.disposed).toBe(true);
  expect(red.disposed || green.disposed || g.disposed).toBe(false);
});

it("preserves separately editable group scopes when static draws share materials and current priorities", () => {
  const scene = new Scene(),
    left = new Group(),
    right = new Group();
  const g = geom(),
    m = new UnlitMaterial();
  const a = new Mesh(g, m),
    b = new Mesh(g, m),
    c = new Mesh(g, m),
    d = new Mesh(g, m);
  scene.add(left.add(a, b), right.add(c, d));
  const optimizer = new SceneOptimizer(scene);
  optimizer.toBatchedMesh();
  try {
    expect(
      optimizer.batches.map((batch) => [batch.parent, batch.instanceCount]),
    ).toEqual([
      [a, 2],
      [c, 2],
    ]);
    right.groupRenderOrder = -3;
    expect(
      buildRenderList(scene, []).map((item) => item.groupRenderOrder),
    ).toEqual([-3, 0]);
  } finally {
    optimizer.dispose();
  }
});

it("batches static groups by their inherited numeric priority, preserving different priorities", () => {
  const scene = new Scene(),
    high = new Group();
  high.groupRenderOrder = 6;
  const geometry = geom(),
    material = new UnlitMaterial();
  const mesh = () => new Mesh(geometry, material);
  const first = mesh(),
    second = mesh(),
    third = mesh(),
    fourth = mesh();
  const inherited = new Group();
  inherited.groupRenderOrder = undefined;
  scene.add(
    new Group().add(first),
    new Group().add(second),
    high.add(third, inherited.add(fourth)),
  );
  const optimizer = new SceneOptimizer(scene);
  try {
    optimizer.toBatchedMesh({ groupOrder: "static" });
    expect(
      optimizer.batches.map((batch) => [batch.parent, batch.instanceCount]),
    ).toEqual([
      [first, 2],
      [third, 2],
    ]);
    expect(
      buildRenderList(scene, []).map((item) => item.groupRenderOrder),
    ).toEqual([0, 6]);
  } finally {
    optimizer.dispose();
    geometry.dispose();
    material.dispose();
  }
});
