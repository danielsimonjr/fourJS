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

it.each([
  ["point", PointLight],
  ["spot", SpotLight],
] as const)(
  "matches r187 authored distance attenuation for %s through its range cutoff",
  (_kind, Light) => {
    const geometry = planeGeometry();
    geometry.uvs1 = geometry.uvs;
    const mesh = new Mesh(geometry, new StandardMaterial());
    const light = new Light({ intensity: 1, range: 4, decay: 2 });
    // Recover the first jittered sample position so that the beam is on-axis.
    const sample = light.position.clone();
    const bake = new LightMapper(1, (position) => sample.copy(position), {
      lights: [light],
    });
    bake.addObjects([mesh]);
    bake.update();
    for (const d of [0.05, 1, 3.5, 3.95, 4, 4.05]) {
      light.position.set(sample.x, sample.y, d);
      bake.reset();
      bake.update();
      const actual = decodeFloat16(
        new Uint16Array(bake.texture.data!.buffer)[0],
      );
      // r187 lights_pars_begin.glsl.js getDistanceAttenuation, in native irradiance units.
      const expected =
        (Math.PI * Math.max(1 - (d / 4) ** 4, 0) ** 2) / Math.max(d * d, 0.01);
      if (d >= 4) expect(actual).toBe(0);
      else expect(actual / expected).toBeCloseTo(1, 3);
    }
    bake.dispose();
  },
);

it("averages covered samples across updates and restarts jitter and accumulation on reset", () => {
  const geometry = planeGeometry();
  geometry.uvs1 = geometry.uvs;
  const mesh = new Mesh(geometry, new StandardMaterial());
  const bake = new LightMapper(1, (_p, _n, i, out) => out.set(i + 1, 0, 0));
  bake.addObjects([mesh]);
  const red = () =>
    decodeFloat16(new Uint16Array(bake.texture.data!.buffer)[0]);
  bake.update(2);
  expect(red()).toBe(1.5);
  bake.update();
  expect(red()).toBe(2);
  bake.reset();
  bake.update();
  expect(red()).toBe(1);
  bake.dispose();
});
