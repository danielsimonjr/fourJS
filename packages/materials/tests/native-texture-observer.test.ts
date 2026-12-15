import { expect, it } from "vitest";
import { NodeMaterialObserver } from "../src/node-material-observer.js";

it("tracks native byte textures and mutable colors by the channels in use", () => {
  const o = new NodeMaterialObserver();
  const map = {
    id: "shared",
    data: new Uint8Array(4),
    width: 1,
    height: 1,
    version: 0,
    cacheVersion: 1,
    offset: { x: 0.5, y: 0 },
    repeat: { x: 1, y: 1 },
    center: { x: 0, y: 0 },
    rotation: 0,
    matrixAutoUpdate: true,
    matrix: { elements: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
  };
  const m = { map, color: { r: 0.5, g: 0.1, b: 0.25 } };
  expect(o.observe(m).refresh).toBe(false);
  map.matrix.elements[0] = 0.7;
  expect(o.observe(m).refresh).toBe(false);
  for (const v of [map.offset, map.repeat, map.center]) {
    v.x += 0.1;
    expect(o.observe(m).changed).toEqual(["map"]);
  }
  map.rotation = 0.1;
  m.color.b = 0.7;
  expect(o.observe(m).changed).toEqual(["color", "map"]);
  map.matrixAutoUpdate = false;
  map.offset.y = 0.2;
  expect(o.observe(m).refresh).toBe(false);
  map.matrix.elements[1] = 0.1;
  expect(o.observe(m).changed).toEqual(["map"]);
  map.cacheVersion++;
  expect(o.observe(m).changed).toEqual(["map"]);
});

it("distinguishes transforms becoming available from an unchanged sparse record", () => {
  const o = new NodeMaterialObserver();
  const map: Record<string, unknown> = { isTexture: true };
  const m = { map, normalScale: { x: 2 } };
  o.observe(m);
  function changed() {
    expect(o.observe(m).changed).toEqual(["map"]);
  }
  map.offset = { x: 0 };
  changed();
  map.matrix = { elements: [1, 0] };
  changed();
  map.matrix = { elements: [1, 0, 0] };
  changed();
  delete map.matrix;
  changed();
  delete map.offset;
  changed();
  expect(o.observe(m).refresh).toBe(false);
});
