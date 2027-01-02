import { expect, it } from "vitest";
import {
  BufferAttribute,
  BufferGeometry,
  Float16BufferAttribute,
  mergeVertices,
} from "../src/index.js";
import { weldGeometryStreams } from "../src/merge-vertices.js";

it("checks exact stream values on hash collisions and canonicalizes signed zero", () => {
  // Flipping the two float sign bits cancels in the rolling 32-bit hash.
  const positions = Float32Array.of(1, 1, -0, -1, -1, 0, 1, 1, 0);
  const normals = new Float32Array(positions.length);
  const source = new BufferGeometry({
    positions,
    normals,
    mode: "points",
    indices: Uint16Array.of(2, 1, 0, 2),
    joints: new Uint16Array(12),
    weights: new Float32Array(12).fill(0.25),
    positions1: positions,
    extraMorphTargets: [{ positions }],
  });
  const result = mergeVertices(source, 0);
  expect(result.indices).toEqual(Uint16Array.of(0, 1, 0, 0));
  expect(result.positions).toEqual(Float32Array.of(1, 1, 0, -1, -1, 0));
  // Mutated streams must still be rejected on output, including distinct NaN payloads.
  new Uint32Array(normals.buffer).set([
    0x7fc00001, 0, 0, 0x7fc00001, 0, 0, 0x7fc00002, 0, 0,
  ]);
  expect(() => mergeVertices(source, 0)).toThrow(/finite/);
  result.dispose();
  source.dispose();
});

it("keeps distinct quantized values with colliding hashes separate after growing the vertex cache", () => {
  const positions = new Float32Array(4101 * 3);
  positions.set([128, -2147483520, 0, -2147483520, 128, 0]);
  for (let i = 2; i < 4100; i++) positions[i * 3] = i;
  positions.set(positions.subarray(0, 3), 4100 * 3);
  const source = new BufferGeometry({ positions, mode: "points" });
  const result = mergeVertices(source, 1);
  expect(result.vertexCount).toBe(4100);
  expect(result.indices!.slice(0, 3)).toEqual(Uint16Array.of(0, 1, 2));
  expect(result.indices!.slice(-2)).toEqual(Uint16Array.of(4099, 0));
  result.dispose();
  source.dispose();
});

it.each([false, true])(
  "verifies wide and non-integer buckets against named, normalized and half-float streams (truncate=%s)",
  (truncate) => {
    const source = new BufferGeometry({
      positions: Float32Array.from(
        { length: 12 },
        (_, i) => [-2147483648, 1e12, 1e25][i % 3],
      ),
      mode: "points",
      joints: new Uint16Array(16),
      weights: new Float32Array(16).fill(0.25),
    });
    source.setAttribute(
      "large",
      new BufferAttribute(Float32Array.of(1e25, 1e25, 1e25, 1e22), 1),
    );
    source.setAttribute(
      "half",
      new Float16BufferAttribute([0x3800, 0x3800, 0x3800, 0x3800], 1),
    );
    source.setAttribute(
      "mask",
      new BufferAttribute(Uint8Array.of(0, 0, 1, 0), 1, true),
    );
    source.setAttribute(
      "offset",
      new BufferAttribute(Float32Array.of(2), 1, false, "instance"),
    );
    const result = weldGeometryStreams(source, 1, true, truncate);
    expect(result.indices).toEqual(
      truncate ? Uint16Array.of(0, 0, 0, 1) : Uint16Array.of(0, 0, 1, 2),
    );
    result.dispose();
    source.dispose();
  },
);

it("compares named values exactly when tolerance is zero and validates source lifetimes", () => {
  const source = new BufferGeometry({
    positions: Float32Array.of(-0, 0, 0, 0, 0, 0, 0, 0, 0),
    mode: "points",
  });
  source.setAttribute(
    "density",
    new BufferAttribute(Float32Array.of(NaN, NaN, 0), 1),
  );
  source.setAttribute(
    "half",
    new Float16BufferAttribute([0x3800, 0x3800, 0x3800], 1),
  );
  const result = mergeVertices(source, 0);
  expect(result.indices).toEqual(Uint16Array.of(0, 0, 1));
  expect(() => mergeVertices(source, NaN)).toThrow(/tolerance/);
  result.dispose();
  source.dispose();
  expect(() => mergeVertices(source)).toThrow(/disposed/);
});

it("can disregard split normals without dropping wide named attributes", () => {
  const source = new BufferGeometry({
    positions: new Float32Array(9),
    normals: Float32Array.of(0, 1, 0, 0, -1, 0, 0, 1, 0),
  });
  source.setAttribute(
    "distance",
    new BufferAttribute(Float32Array.of(1e10, 1e10, 2e10), 1),
  );
  const merged = weldGeometryStreams(source, 1, false);
  expect(merged.indices).toEqual(Uint16Array.of(0, 0, 1));
  merged.dispose();
  source.dispose();
});

it("opts into r187 negative coordinate buckets without changing native rounding or exact welding", () => {
  const source = new BufferGeometry({
    positions: Float32Array.of(-0.75, 0, 0, 0, 0, 0, 0.75, 0, 0),
  });
  const nearest = mergeVertices(source, 1);
  const r187 = mergeVertices(source, 1, true);
  const exact = mergeVertices(source, 0, true);
  expect(nearest.indices).toEqual(Uint16Array.of(0, 1, 2));
  expect(r187.indices).toEqual(Uint16Array.of(0, 0, 1));
  expect(r187.positions).toEqual(Float32Array.of(-0.75, 0, 0, 0.75, 0, 0));
  expect(exact.indices).toEqual(nearest.indices);
  for (const g of [source, nearest, r187, exact]) g.dispose();
});
