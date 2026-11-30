import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { Group, OrthographicCamera, Scene } from "@fourjs/scene";
import {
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
