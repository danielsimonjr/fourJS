import { Path as RefPath, Shape, ExtrudeGeometry, Vector2 } from "three";
import { expect, it } from "vitest";
import { extrudeGeometry } from "../src/index.js";
const points = (coords) => coords.map(([x, y]) => new Vector2(x, y));
const profiles = [
  {
    outline: points([
      [1, 2],
      [7, 2],
      [8, 5],
      [5, 8],
      [1, 8],
    ]),
    holes: [
      points([
        [3, 4],
        [3, 5],
        [4, 5],
        [4, 4],
      ]),
    ],
  },
  {
    outline: points([
      [-4, -3],
      [-2, -3],
      [-3, -1],
    ]),
  },
];
const refs = profiles.map(({ outline, holes }) => {
  const s = new Shape(outline);
  s.holes = (holes ?? []).map((h) => new RefPath(h));
  return s;
});
// Cap triangulators may choose different diagonals. Compare complete position/UV associations per material.
function values(pos, uv, index, group) {
  const result = new Set();
  for (let i = group.start; i < group.start + group.count; i++) {
    const j = index?.[i] ?? i;
    result.add(
      [...pos.slice(3 * j, 3 * j + 3), ...uv.slice(2 * j, 2 * j + 2)]
        .map((v) => Math.round(v * 1e4))
        .join(","),
    );
  }
  return result;
}
it.each([false, true])(
  "matches r187 cap placement and world UVs on authored profiles with bevel=%s",
  (bevelEnabled) => {
    const options = {
      steps: 3,
      depth: 2.5,
      bevelEnabled,
      bevelSize: 0.05,
      bevelThickness: 0.15,
      bevelSegments: 2,
    };
    const native = extrudeGeometry({
      shapes: profiles,
      ...options,
      depthOrigin: "start",
      linearUVs: "world",
    });
    const ref = new ExtrudeGeometry(refs, options);
    expect(native.groups.map((g) => [g.count, g.materialIndex])).toEqual(
      ref.groups.map((g) => [g.count, g.materialIndex]),
    );
    native.groups.forEach((g, i) => {
      expect(values(native.positions, native.uvs, native.indices, g)).toEqual(
        values(
          ref.attributes.position.array,
          ref.attributes.uv.array,
          undefined,
          ref.groups[i],
        ),
      );
    });
  },
);
it("sets world UV projection and depth origin independently", () => {
  const options = { shape: profiles[0].outline, depth: 4 };
  const original = extrudeGeometry(options),
    shifted = extrudeGeometry({ ...options, depthOrigin: "start" }),
    projected = extrudeGeometry({ ...options, linearUVs: "world" });
  expect(shifted.uvs).toEqual(original.uvs);
  expect(projected.positions).toEqual(original.positions);
  expect(projected.uvs).not.toEqual(original.uvs);
  for (let i = 2; i < original.positions.length; i += 3)
    expect(shifted.positions[i] - original.positions[i]).toBe(2);
});
