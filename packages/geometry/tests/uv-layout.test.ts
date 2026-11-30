import { expect, it } from "vitest";
import { BufferGeometry, uvLayoutSvg } from "../src/index.js";
const create = () =>
  new BufferGeometry({
    positions: new Float32Array(9),
    uvs: Float32Array.of(0, 0, 1, 0, 0, 1),
    uvs1: Float32Array.of(1, 2, 2, 2, 1, 3),
    indices: Uint16Array.of(2, 0, 1),
  });
it("labels the native index order and uses bottom-left UV coordinates", () => {
  const g = create();
  const svg = uvLayoutSvg(g, { size: 102 });
  expect(svg).toContain('points="0.5,0.5 0.5,100.5 100.5,100.5"');
  for (const label of ["0", "a2", "b0", "c1"])
    expect(svg).toContain(">" + label + "</text>");
  expect(uvLayoutSvg(g, { size: 102, tile: [1, 2], channel: 1 })).toBe(svg);
  expect(
    uvLayoutSvg(g, { channel: 1, wrapLabels: true }).match(/<text /g),
  ).toHaveLength(8);
  g.indices = undefined;
  expect(uvLayoutSvg(g, { labels: false })).not.toContain("<text");
  expect(uvLayoutSvg(g)).toContain(">a0</text>");
});
it("rejects missing channels, bad bounds, and post-construction UV edits", () => {
  const g = create();
  expect(() => uvLayoutSvg(g, { size: 1 })).toThrow(/size/);
  expect(() => uvLayoutSvg(g, { tile: [0, 1.5] })).toThrow(/tile/);
  g.uvs1 = undefined;
  expect(() => uvLayoutSvg(g, { channel: 1 })).toThrow(/channel/);
  g.uvs![0] = NaN;
  expect(() => uvLayoutSvg(g)).toThrow(/coordinate/);
});
