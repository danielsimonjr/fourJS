import { expect, it } from "vitest";
import { createDistanceMaterial, type MaterialTexture } from "../src/index.js";

it("supplies the native point-shadow defaults and keeps world-space reference uniforms live", () => {
  const m = createDistanceMaterial();
  expect(Array.from(m.getUniform("referencePosition"))).toEqual([0, 0, 0]);
  expect(Array.from(m.getUniform("distanceRange"))).toEqual([0.5, 500]);
  m.setUniform("referencePosition", [2, -1, 4]);
  expect(Array.from(m.getUniform("referencePosition"))).toEqual([2, -1, 4]);
  for (const options of [
    { nearDistance: -1 },
    { nearDistance: 2, farDistance: 2 },
    { farDistance: Infinity },
    { referencePosition: [0, NaN, 0] as const },
    { alphaCutoff: 1.1 },
  ]) {
    expect(() => createDistanceMaterial(options)).toThrow(RangeError);
  }
});
it("samples separately transformed alpha channels only for active masking", () => {
  const texture = {} as MaterialTexture;
  const m = createDistanceMaterial({
    map: texture,
    alphaMap: texture,
    alphaCutoff: 0.5,
    mapTransform: { texCoord: 1, offset: [0.5, 0] },
    alphaMapTransform: { rotation: Math.PI / 2, repeat: [-1, 1] },
  });
  expect(m.getTexture("map")).toBe(texture);
  expect(m.getTexture("alphaMap")).toBe(texture);
  expect(m.graph.alphaDiscard).toMatchObject({ cutoff: 0.5, opaque: true });
  expect(
    createDistanceMaterial({ alphaHash: true }).graph.alphaDiscard?.hash,
  ).toBe(true);
  expect(() =>
    createDistanceMaterial({ map: texture }).getTexture("map"),
  ).toThrow();
});

it("shares per-vertex displacement with the interpolated radial measurement", () => {
  const displacementMap = {} as MaterialTexture;
  const m = createDistanceMaterial({ displacementMap });
  expect(m.getTexture("displacementMap")).toBe(displacementMap);
  expect(Array.from(m.getUniform("displacement"))).toEqual([1, 0]);
  expect(m.graph.positionOffset).toBeDefined();
  expect(m.graph.nodes.some((node) => node.kind === "interpolate")).toBe(true);
  for (const options of [
    { displacementScale: Infinity },
    { displacementBias: NaN },
  ])
    expect(() =>
      createDistanceMaterial({ displacementMap, ...options }),
    ).toThrow(/finite displacement/);
});
