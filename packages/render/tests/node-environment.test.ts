import { expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Scene } from "@fourjs/scene";
import { Texture } from "../src/texture.js";
import {
  bindNodeEnvironment,
  resolveNodeEnvironment,
} from "../src/node-environment.js";
import { setEnvironmentLight } from "../src/environment-light.js";
it("resolves the drawn root, its changing strength and an absent or disposed radiance cube", () => {
  const root = new Scene(),
    other = new Scene();
  const cube = () =>
    new Texture({
      width: 1,
      height: 1,
      data: new Uint8Array(24),
      dimension: "cube",
    });
  const fallback = cube(),
    sky = cube(),
    b = new NodeMaterialBuilder();
  b.output.color = b
    .sampler("sky", b.constant([0, 0, 1]), "cube")
    .multiply(b.uniform("settings", "vec2").swizzle("x"))
    .add(b.uniform("rotation", "vec4"));
  const material = b.build({ textures: { sky: fallback } });
  const binding = {
    sampler: "sky",
    settings: "settings",
    rotation: "rotation",
    fallback,
  };
  resolveNodeEnvironment(material, root);
  expect(() =>
    bindNodeEnvironment(material, {
      ...binding,
      fallback: new Texture({ width: 1, height: 1, data: new Uint8Array(4) }),
    }),
  ).toThrow(/cube/);
  bindNodeEnvironment(material, binding);
  setEnvironmentLight(root, sky, 2, { x: 0, y: 0.7, z: 0 });
  resolveNodeEnvironment(material, root);
  expect(material.getTexture("sky")).toBe(sky);
  expect(material.getUniform("settings")[0]).toBe(2);
  expect(material.getUniform("rotation")[1]).toBeCloseTo(-Math.sin(0.35));
  resolveNodeEnvironment(material, other);
  expect(material.getTexture("sky")).toBe(fallback);
  expect(Array.from(material.getUniform("rotation"))).toEqual([0, 0, 0, 1]);
  setEnvironmentLight(root, sky, 0.5);
  resolveNodeEnvironment(material, root);
  expect(material.getUniform("settings")[0]).toBe(0.5);
  sky.dispose();
  resolveNodeEnvironment(material, root);
  expect(material.getTexture("sky")).toBe(fallback);
  expect(material.getUniform("settings")[0]).toBe(0);
  resolveNodeEnvironment(material, root);
});
