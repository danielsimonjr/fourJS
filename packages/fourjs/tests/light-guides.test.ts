import { expect, it } from "vitest";
import { DebugDrawBuffer, debugDrawStreams } from "@fourjs/diagnostics";
import {
  DirectionalLight,
  HemisphereLight,
  Group,
  PointLight,
  RectAreaLight,
  SpotLight,
} from "@fourjs/scene";
import { collectLightGuide } from "../src/light-guides.js";
it("draws a finite spot range and follows moving emitters including floodlight angles", () => {
  const group = new Group(),
    spot = new SpotLight({
      range: 5,
      outerConeAngle: Math.PI / 2,
      color: [1, 0.5, 0],
    });
  group.add(spot);
  group.position.set(3, 2, 1);
  group.scale.set(3, 2, 4);
  const b = new DebugDrawBuffer();
  expect(collectLightGuide(b, spot, { segments: 4 })).toBe(8);
  let stream = debugDrawStreams(b);
  expect([...stream.colors.slice(0, 4)]).toEqual([1, 0.5, 0, 1]);
  for (let i = 0; i < 24; i += 3) {
    expect(stream.positions[i + 2]).toBeCloseTo(1);
    expect(
      Math.hypot(stream.positions[i] - 3, stream.positions[i + 1] - 2),
    ).toBeCloseTo(5);
  }
  b.clear();
  spot.outerConeAngle = Math.PI;
  group.position.set(0, 0, 0);
  collectLightGuide(b, spot, { segments: 4 });
  stream = debugDrawStreams(b);
  expect(stream.positions[2]).toBeCloseTo(5);
});
it("draws range spheres, transformed rectangular emitters and directional axes", () => {
  const b = new DebugDrawBuffer(),
    area = new RectAreaLight({ width: 4, height: 2 });
  area.scale.set(2, 3, 5);
  expect(collectLightGuide(b, area)).toBe(4);
  expect([...debugDrawStreams(b).positions.slice(0, 6)]).toEqual([
    -4, -3, 0, 4, -3, 0,
  ]);
  expect(
    collectLightGuide(b, new PointLight(), { distance: 2, segments: 5 }),
  ).toBe(15);
  expect(collectLightGuide(b, new DirectionalLight(), { distance: 3 })).toBe(5);
  expect([...debugDrawStreams(b).positions.slice(-6)]).toEqual([
    0, 0, 0, 0, 0, -3,
  ]);
  expect(() => collectLightGuide(b, area, { segments: 1 })).toThrow();
  expect(() => collectLightGuide(b, area, { distance: Infinity })).toThrow();
});

it("draws the sky and ground of a hemisphere in their own colors", () => {
  const b = new DebugDrawBuffer(),
    sky = new HemisphereLight({
      color: [0.25, 0.5, 1],
      groundColor: [1, 0.5, 0.25],
    });
  expect(collectLightGuide(b, sky, { distance: 2 })).toBe(12);
  const { positions, colors } = debugDrawStreams(b);
  expect([...positions.slice(9, 12)]).toEqual([0, 2, 0]);
  expect([...positions.slice(15, 18)]).toEqual([0, -2, 0]);
  expect([...colors.slice(8, 12)]).toEqual([0.25, 0.5, 1, 1]);
  expect([...colors.slice(16, 20)]).toEqual([1, 0.5, 0.25, 1]);
});
