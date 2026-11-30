import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { PointLight, SpotLight } from "@fourjs/scene";
import { expect, it } from "vitest";
import { LightMapper, Mesh, decodeFloat16 } from "../src/index.js";

it("bakes front and back normals, point attenuation, spot cones and shadow visibility", () => {
  const g = planeGeometry(),
    m = new StandardMaterial(),
    mesh = new Mesh(g, m);
  g.uvs1 = g.uvs;
  const spot = new SpotLight({ intensity: 1, range: 4, decay: 2 }),
    point = new PointLight({ intensity: 2 });
  spot.position.z = 1;
  point.position.z = 2;
  const bake = new LightMapper(1, (_p, n, _i, out) => out.set(0, 0, n.z), {
    lights: [spot, point],
    visibility: (light) => (light === point ? 0 : 0.5),
  });
  bake.addObjects([mesh]);
  bake.update();
  const words = new Uint16Array(bake.texture.data!.buffer);
  expect(decodeFloat16(words[0])).toBeGreaterThan(0.5);
  expect(decodeFloat16(words[2]) - decodeFloat16(words[0])).toBeCloseTo(1, 2);
  m.side = "back";
  bake.reset();
  bake.update();
  expect(decodeFloat16(words[0])).toBe(0);
  expect(decodeFloat16(words[2])).toBe(-1);
  m.visible = false;
  bake.reset();
  bake.update();
  expect(decodeFloat16(words[2])).toBe(0);
  bake.dispose();
  expect(bake.texture.disposed).toBe(true);
  expect(g.disposed).toBe(false);
});

it("keeps the last completed map if a sampler fails or re-enters the baker", () => {
  const g = planeGeometry(),
    mesh = new Mesh(g, new StandardMaterial());
  let fail = false;
  const bake = new LightMapper(4, (_p, _n, i, out) => {
    if (fail) {
      expect(() => bake.reset()).toThrow();
      expect(() => bake.dispose()).toThrow();
    }
    out.set(fail ? Infinity : i, 0, 0);
  });
  bake.addObjects([mesh]);
  expect(() => bake.update()).toThrow(/UV1/);
  g.uvs1 = g.uvs;
  bake.update(3);
  const previous = bake.texture.data!.slice();
  fail = true;
  expect(() => bake.update()).toThrow(/finite/);
  expect(bake.texture.data).toEqual(previous);
  expect(bake.samples).toBe(3);
  expect(() => bake.update(254)).toThrow();
  expect(() => new LightMapper(0, () => {})).toThrow();
  bake.dispose();
  expect(() => bake.update()).toThrow();
});
