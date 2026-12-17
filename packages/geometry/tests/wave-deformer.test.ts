import { expect, it } from "vitest";
import { BufferGeometry, WaveDeformer } from "../src/index.js";

const options = { startX: 1, fullX: 3, wavelength: 4 };
function strip(lit = true) {
  return new BufferGeometry({
    positions: new Float32Array([1, 0, 0, 2, 1, 2, 3, 0, 0]),
    ...(lit
      ? {
          normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
          tangents: new Float32Array([1, 0, 0, 1, 1, 0, 0, -1, 1, 0, 0, 1]),
        }
      : {}),
  });
}
it("pins the root, ramps the wave and recovers a pose without drift or new buffers", () => {
  const g = strip();
  const wave = new WaveDeformer(g, options);
  const positions = g.positions,
    rest = positions.slice(),
    version = g.version;
  wave.update(0, 2, 3);
  expect(g.version).toBe(version + 1);
  expect(g.positions).toBe(positions);
  expect([...positions.slice(0, 6)]).toEqual([1, 0, 0, 2, 2, 2]);
  expect(positions[8]).toBeCloseTo(-3);
  const pose = positions.slice();
  wave.update(Math.PI / 2, 2);
  expect(positions[7]).toBeCloseTo(2);
  expect(positions[8]).toBe(0);
  wave.update(0, 2, 3);
  expect(positions).toEqual(pose);
  wave.update(0, 0);
  expect(positions).toEqual(rest);
  expect(g.tangents).toEqual(strip().tangents);
  expect(g.normals).toEqual(strip().normals);
});
it("transforms normals by the inverse transpose and preserves tangent handedness", () => {
  const g = strip();
  const wave = new WaveDeformer(g, options);
  wave.update(0, 2, 3);
  const [nx, ny, nz] = g.normals!.slice(3, 6);
  const [tx, ty, tz, w] = g.tangents!.slice(4, 8);
  expect(nx * tx + ny * ty + nz * tz).toBeCloseTo(0);
  expect(ty / tx).toBeCloseTo(1.5);
  expect(tz / tx).toBeCloseTo((-3 * Math.PI) / 4);
  expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1);
  expect(Math.hypot(tx, ty, tz)).toBeCloseTo(1);
  expect(w).toBe(-1);
});
it("accepts position-only data and rejects invalid parameters before writing", () => {
  const g = strip(false);
  for (const bad of [
    { startX: NaN },
    { fullX: 0 },
    { wavelength: 0 },
    { wavelength: Infinity },
  ])
    expect(() => new WaveDeformer(g, { ...options, ...bad })).toThrow(
      RangeError,
    );
  const wave = new WaveDeformer(g, options);
  wave.update(0, 2);
  expect(g.positions[4]).toBe(2);
  for (const values of [
    [NaN, 0, 0],
    [0, Infinity, 0],
    [0, 0, 1e100],
  ])
    expect(() => wave.update(values[0], values[1], values[2])).toThrow(
      RangeError,
    );
  expect(g.positions[4]).toBe(2);
  wave.update(0, 0);
  expect(g.positions[4]).toBe(1);
  g.dispose();
  expect(() => wave.update(0, 0)).toThrow(TypeError);
  expect(() => new WaveDeformer(g, options)).toThrow(TypeError);
});
