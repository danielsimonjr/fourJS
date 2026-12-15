import * as T from "three";
import { it, expect } from "vitest";
import {
  BufferGeometry,
  normalizeSkinWeights,
  computeLineDistances,
} from "../src/index.js";

it("accumulates pair lengths across gaps without charging the jumps", () => {
  const positions = new Float32Array([
    1, 2, 3, 4, 6, 3, -8, 3, 5, -8, 4, 6, 2, 3, 0, 2, 3, 0,
  ]);
  const native = new BufferGeometry({ positions, mode: "lines" });
  const geometry = new T.BufferGeometry().setAttribute(
    "position",
    new T.BufferAttribute(positions, 3),
  );
  const segments = new T.LineSegments(geometry);
  segments.computeLineDistances();
  const version = native.version;
  computeLineDistances(native);
  expect(native.getAttribute("lineDistance").array).toEqual(
    geometry.getAttribute("lineDistance").array,
  );
  expect(native.version).toBeGreaterThan(version);
  const indexed = new BufferGeometry({
    positions,
    mode: "lines",
    indices: new Uint16Array([0, 1, 0, 2]),
  });
  expect(() => computeLineDistances(indexed)).toThrow(/non-indexed/);
});

it("normalizes only on request, preserving signed influences and replacing an empty joint tuple", () => {
  const weights = new Float32Array([1, 2, 0, 3, 0, 0, 0, 0, -1, 3, -1, 0]);
  const positions = new Float32Array(9);
  const native = new BufferGeometry({ positions, weights: weights.slice() });
  const geometry = new T.BufferGeometry().setAttribute(
    "skinWeight",
    new T.BufferAttribute(weights, 4),
  );
  const mesh = new T.SkinnedMesh(geometry);
  const version = native.version;
  mesh.normalizeSkinWeights();
  normalizeSkinWeights(native);
  expect(native.weights).toEqual(weights);
  expect(native.version).toBe(version + 1);
});
