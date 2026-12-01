import { getSceneFog } from "@fourjs/render";
import * as THREE from "three";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/index.js";

it("restores both Three scene fog equations and linear color", () => {
  const scene = new THREE.Scene();
  expect(getSceneFog(parseThreeObject(scene.toJSON()).root)).toBeUndefined();
  for (const source of [
    new THREE.Fog(0x3562af, 1.5, 23),
    new THREE.FogExp2(0x3562af, 0.071),
  ]) {
    source.name = "mountain";
    scene.fog = source;
    const fog = getSceneFog(parseThreeObject(scene.toJSON()).root)!;
    expect(fog.name).toBe(source.name);
    expect(fog).toMatchObject(
      source instanceof THREE.Fog
        ? { kind: "linear", near: 1.5, far: 23 }
        : { kind: "exp2", density: 0.071 },
    );
    source.color
      .toArray()
      .forEach((channel, i) => expect(fog.color[i]).toBeCloseTo(channel, 7));
  }
});
it("rejects invalid fog types and colors", () => {
  const read = (type: string, color: number) =>
    parseThreeObject({
      object: { type: "Scene", uuid: "scene", fog: { type, color } },
    });
  expect(() => read("CustomFog", 0)).toThrow(/fog type/);
  expect(() => read("Fog", -1)).toThrow(/fog.color/);
});
