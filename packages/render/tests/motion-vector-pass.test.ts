import { expect, it } from "vitest";
import { planeGeometry, type BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { Group, MorphWeights, OrthographicCamera, Scene } from "@fourjs/scene";
import {
  BatchedMesh,
  Mesh,
  MotionVectorPass,
  Renderable,
  RenderTarget,
} from "../src/index.js";

it("commits exposure history after a successful draw and isolates caller resources", () => {
  const s = new Scene(),
    parent = new Group(),
    camera = new OrthographicCamera({ left: -1, right: 1, top: 1, bottom: -1 });
  const g = planeGeometry(),
    material = new UnlitMaterial({ side: "back" }),
    skipped = new StandardMaterial({ alphaCutoff: 0.5 });
  g.addGroup(0, 3, 0);
  g.addGroup(3, 3, 1);
  const mesh = new Renderable(g, [material, skipped]);
  const transparent = new Mesh(g, new UnlitMaterial({ transparent: true }));
  parent.add(mesh, transparent);
  s.add(parent, camera);
  const pass = new MotionVectorPass();
  const dst = new RenderTarget({ width: 8, height: 8, format: "rgba16float" });
  let vel: NodeMaterial | undefined,
    delta = 0,
    fail = false,
    count = 0;
  const r = {
    render(capture: Scene) {
      count = capture.children.length;
      if (count) {
        const m = (capture.children[0] as Mesh<readonly NodeMaterial[]>)
          .material;
        expect(m).toHaveLength(1);
        vel = m[0];
        expect(vel.side).toBe("back");
        delta = vel.getUniform("current")[12] - vel.getUniform("previous")[12];
      }
      if (fail) throw Error("capture failed");
    },
  };
  const capture = () => pass.render(r, s, camera, dst);
  capture();
  expect(delta).toBe(0);
  parent.position.set(0.25, 0, 0);
  fail = true;
  expect(capture).toThrow("capture failed");
  parent.position.set(0.5, 0, 0);
  fail = false;
  capture();
  expect(delta).toBe(0.5);
  parent.position.set(0.75, 0, 0);
  dst.resize(9, 8);
  capture();
  expect(delta).toBe(0);
  parent.position.set(1, 0, 0);
  pass.reset();
  capture();
  expect(delta).toBe(0);
  material.visible = false;
  capture();
  expect(count).toBe(0);
  material.visible = true;
  mesh.layers = 2;
  camera.layers = 1;
  capture();
  expect(count).toBe(0);
  mesh.layers = 1;
  parent.enabled = false;
  capture();
  expect(count).toBe(0);
  parent.enabled = true;
  capture();
  expect(delta).toBe(0);
  expect(mesh.material[0]).toBe(material);
  pass.dispose();
  pass.dispose();
  expect(vel?.disposed).toBe(true);
  expect(g.disposed || material.disposed || dst.disposed).toBe(false);
  expect(capture).toThrow(/live/);
});

it("rejects incomplete capture targets and accepts distinct histories for one camera", () => {
  const s = new Scene(),
    camera = new OrthographicCamera(),
    pass = new MotionVectorPass(),
    r = { render() {} };
  const run = (t: RenderTarget) => pass.render(r, s, camera, t, {});
  for (const opts of [
    { format: "rgba8" },
    { format: "rgba16float", depth: false },
  ] as const)
    expect(() =>
      run(new RenderTarget({ width: 1, height: 1, ...opts })),
    ).toThrow(/RGBA16F/);
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  run(target);
  target.dispose();
  expect(() => run(target)).toThrow(/live/);
  pass.dispose();
});

it("keeps completed morph poses independent of failed frames and releases its scratch geometry", () => {
  const shape = planeGeometry(),
    material = new UnlitMaterial();
  shape.positions1 = shape.positions.map((v, i) => (i % 3 === 0 ? v + 1 : v));
  shape.addGroup(0, 3, 0);
  shape.setDrawRange(1, 4);
  const m = new Mesh(shape, [material]),
    scene = new Scene(),
    camera = new OrthographicCamera(),
    pass = new MotionVectorPass();
  scene.add(m, camera);
  const target = new RenderTarget({
    width: 4,
    height: 4,
    format: "rgba16float",
  });
  let fail = false,
    geom: BufferGeometry = shape,
    pair: number[] = [];
  const renderer = {
    render(s: Scene) {
      geom = (s.children[0] as Mesh).geometry;
      pair = [
        geom.positions[0],
        geom.getAttribute("previousPosition")?.array[0] ?? NaN,
      ];
      if (fail) throw Error("draw failed");
    },
  };
  const capture = () => pass.render(renderer, scene, camera, target);
  capture();
  const weights = new MorphWeights([1]);
  m.addComponent(weights);
  capture();
  expect(pair).toEqual([0.5, -0.5]);
  const scratch = geom;
  expect(scratch).not.toBe(shape);
  expect(scratch.groups).toEqual(shape.groups);
  expect(scratch.drawRange).toEqual(shape.drawRange);
  weights.weights[0] = 0.25;
  fail = true;
  expect(capture).toThrow("draw failed");
  weights.weights[0] = 0.5;
  fail = false;
  capture();
  expect(pair).toEqual([0, 0.5]);
  m.removeComponent(weights);
  capture();
  expect(pair).toEqual([-0.5, 0]);
  capture();
  expect(geom).toBe(shape);
  const next = planeGeometry();
  next.positions1 = next.positions.map((v) => v + 1);
  m.geometry = next;
  m.addComponent(weights);
  capture();
  expect(pair).toEqual([0, 0]);
  expect(scratch.disposed).toBe(true);
  const owned = geom;
  pass.dispose();
  expect(owned.disposed).toBe(true);
  expect(shape.disposed || next.disposed || material.disposed).toBe(false);
});

it("submits one camera-sorted batch draw, honors per-instance ranges and borrows registered shapes", () => {
  const material = new UnlitMaterial(),
    tile = planeGeometry(),
    batch = new BatchedMesh(material);
  const id = batch.addGeometry(tile),
    first = batch.addInstance(id),
    second = batch.addInstance(id);
  batch.setDrawRangeAt(second, 3, 3);
  const scene = new Scene(),
    c = new OrthographicCamera(),
    dst = new RenderTarget({ width: 4, height: 4, format: "rgba16float" });
  scene.add(batch);
  let geometry = tile,
    draw = 0;
  const r = {
    render(s: Scene) {
      draw = s.children.length;
      geometry = (s.children[0] as Mesh).geometry;
    },
  };
  const pass = new MotionVectorPass();
  pass.render(r, scene, c, dst);
  expect(draw).toBe(1);
  expect(geometry.drawCount).toBe(9);
  expect(
    geometry.getAttribute("previousBatchPosition")!.array.every((v) => v === 0),
  ).toBe(true);
  batch.setVisibleAt(first, false);
  pass.render(r, scene, c, dst);
  expect(draw).toBe(1);
  expect(geometry.drawCount).toBe(3);
  expect(
    Array.from(geometry.getAttribute("previousBatchPosition")!.array).filter(
      (_, i) => i % 4 === 3,
    ),
  ).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
  batch.setDrawRangeAt(second, 0, 0);
  pass.render(r, scene, c, dst);
  expect(geometry.drawCount).toBe(0);
  pass.dispose();
  expect(geometry.disposed).toBe(true);
  expect(batch.geometry.disposed || tile.disposed || material.disposed).toBe(
    false,
  );
});
