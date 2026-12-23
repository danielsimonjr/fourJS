import { expect, it } from "vitest";
import { BufferGeometry, sculptGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
const center = { x: 0, y: 0, z: 0 };
it.each(["drag", "scale", "pinch"])(
  "matches r187 %s movement and publishes edited normals",
  (tool) => {
    const positions = new Float32Array([
      0, 0, 0, 0.25, 0, 0, 0, 0.5, 0, 1, 0, 0, 2, 1, 0, 3, 0, 0,
    ]);
    for (const strength of [-3, 2]) {
      const g = new BufferGeometry({ positions: positions.slice() });
      const stroke =
        tool === "drag"
          ? { tool, offset: { x: 0.25, y: 0, z: strength } }
          : { tool, strength };
      const expected = reference(`${tool} by ${strength}`);
      const previous = g.version;
      expect(sculptGeometry(g, center, 1, stroke)).toBe(
        tool === "drag" ? 3 : 2,
      );
      expect(g.positions).toEqual(expected);
      expect(g.normals.length).toBe(positions.length);
      expect(g.version).toBeGreaterThan(previous);
      const after = g.version;
      expect(sculptGeometry(g, { x: 10, y: 10, z: 10 }, 1, stroke)).toBe(0);
      expect(g.version).toBe(after);
      expect(() => sculptGeometry(g, center, 0, stroke)).toThrow();
      g.dispose();
      expect(() => sculptGeometry(g, center, 1, stroke)).toThrow();
    }
  },
);

it("raises and lowers an oriented surface brush with radius-scaled pressure", () => {
  const positions = new Float32Array([0, 0, 0, 0.25, 0, 0, 0, 1, 0]);
  for (const radius of [0.5, 2])
    for (const strength of [-2, 3]) {
      const g = new BufferGeometry({ positions: positions.slice() });
      const normal = { x: 0, y: 0.6, z: 0.8 };
      const expected = reference(`brush ${radius} by ${strength}`);
      sculptGeometry(g, center, radius, { tool: "brush", normal, strength });
      expect(g.positions).toEqual(expected);
      g.dispose();
    }
});

it("inflates and deflates along the pre-stroke vertex normals", () => {
  const positions = new Float32Array([0, 0, 0, 0.25, 0, 0, 0, 1, 0]);
  for (const strength of [-2, 0, 3])
    for (const authored of [true, false]) {
      const normals = authored
        ? new Float32Array([0, 0, 0, 0, 2, 1, 0, -3, 1])
        : undefined;
      const g = new BufferGeometry({
        positions: positions.slice(),
        normals: normals?.slice(),
      });
      const expected = reference(
        `inflate by ${strength} with ${authored ? "authored" : "computed"} normals`,
      );
      sculptGeometry(g, center, 2, { tool: "inflate", strength });
      expect(g.positions).toEqual(expected);
      if (!authored && !strength) expect(g.normals).toBeUndefined();
      g.dispose();
    }
});

it.each(["crease", "flatten"])(
  "matches signed r187 %s strokes across the working plane",
  (tool) => {
    const positions = new Float32Array([0, 0, -0.25, 0.25, 0, 0.25, 0, 0.5, 0]);
    for (const strength of [-2, 0, 3]) {
      const g = new BufferGeometry({ positions: positions.slice() });
      const stroke = {
        tool,
        strength,
        normal: { x: 0, y: 0, z: 1 },
        planePoint: { x: 0, y: 0, z: 0.05 },
      };
      const expected = reference(`${tool} by ${strength}`);
      sculptGeometry(g, center, 2, stroke);
      expect(g.positions).toEqual(expected);
      g.dispose();
    }
  },
);

it("matches r187 simultaneous boundary and interior smoothing on indexed and expanded fans", () => {
  const vertices = [0, 0, 0.4, -1, -1, 0, 2, -1, 0, 1, 1, 0, -1, 1, 0];
  const indices = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1];
  for (const indexed of [true, false])
    for (const strength of [0, 0.35, 2]) {
      const positions = Float32Array.from(
        indexed
          ? vertices
          : indices.flatMap((i) => vertices.slice(3 * i, 3 * i + 3)),
      );
      const geometry = new BufferGeometry({
        positions: positions.slice(),
        indices: indexed ? Uint16Array.from(indices) : undefined,
      });
      // r187 welds the expanded fan. Its input vertices identify the five results.
      const { before, after } = reference(
        `smooth by ${strength}, ${indexed ? "indexed" : "expanded"}`,
      );
      const originals = new Map();
      for (let i = 0; i < 5; i++)
        originals.set(before.slice(3 * i, 3 * i + 3).join(","), i);
      sculptGeometry(geometry, center, 4, { tool: "smooth", strength });
      for (let i = 0; i < positions.length; i += 3) {
        const offset = 3 * originals.get(positions.slice(i, i + 3).join(","));
        expect(geometry.positions.slice(i, i + 3)).toEqual(
          after.slice(offset, offset + 3),
        );
      }
      geometry.dispose();
    }
});
