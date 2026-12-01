import {
  BufferAttribute,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from "three";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";
import { expect, it } from "vitest";
import { MarchingCubesField, BufferGeometry } from "../src/index.js";

function reference(n: number, limit: number) {
  return new MarchingCubes(n, new MeshBasicMaterial(), false, false, limit);
}
it("matches all 256 polygonisation cases, including ambiguous configurations, against r187", () => {
  const grid = new MarchingCubesField(4),
    three = reference(4, 5);
  const corners = [0, 1, 5, 4, 16, 17, 21, 20];
  three.isolation = 0;
  for (let mask = 0; mask < 256; mask++) {
    grid.values.fill(2);
    for (let i = 0; i < 8; i++)
      grid.values[21 + corners[i]] = mask & (1 << i) ? -1 : 2;
    three.reset();
    three.field.set(grid.values);
    three.update();
    const result = grid.extract(0);
    expect(result.vertexCount).toBe(three.count);
    expect(result.positions).toEqual(
      three.positionArray.slice(0, three.count * 3),
    );
    result.dispose();
  }
  three.geometry.dispose();
});
it("matches the additive and subtractive reciprocal fields and interpolated normal directions", () => {
  const grid = new MarchingCubesField(24),
    three = reference(24, 6000);
  for (const [x, y, z, strength, subtract] of [
    [0.37, 0.5, 0.5, 1, 10],
    [0.62, 0.5, 0.5, 1.2, 12],
    [0.53, 0.6, 0.51, -0.12, 6],
  ] as const) {
    grid.addBall(x, y, z, strength, subtract);
    three.addBall(x, y, z, strength, subtract);
  }
  expect(grid.values).toEqual(three.field);
  three.isolation = 35;
  three.update();
  const result = grid.extract(35);
  expect(result.vertexCount).toBe(three.count);
  let maxPositionError = 0,
    maxNormalError = 0;
  for (let i = 0; i < three.count * 3; i += 3) {
    const n = three.normalArray,
      len = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    for (let j = 0; j < 3; j++) {
      maxPositionError = Math.max(
        maxPositionError,
        Math.abs(result.positions[i + j] - three.positionArray[i + j]),
      );
      maxNormalError = Math.max(
        maxNormalError,
        Math.abs(result.normals![i + j] - n[i + j] / len),
      );
    }
  }
  expect(maxPositionError).toBeLessThan(1e-6);
  expect(maxNormalError).toBeLessThan(2e-6);
  grid.reset();
  expect(grid.extract().vertexCount).toBe(0);
  expect(result.vertexCount).toBeGreaterThan(0);
});
it("extracts a closed sphere with Euler characteristic two, outward winding and bounded radial error", () => {
  const grid = new MarchingCubesField(30),
    radius = 0.47;
  grid.sample((x, y, z) => radius * radius - x * x - y * y - z * z);
  const mesh = grid.extract(0);
  const points = new Set<string>(),
    edges = new Map<string, number>();
  const pos = new BufferAttribute(mesh.positions, 3);
  for (let i = 0; i < mesh.vertexCount; i += 3) {
    const keys: string[] = [];
    for (let k = i; k < i + 3; k++) {
      const x = pos.getX(k),
        y = pos.getY(k),
        z = pos.getZ(k),
        key = [x, y, z].join(",");
      points.add(key);
      keys.push(key);
      expect(Math.abs(Math.hypot(x, y, z) - radius)).toBeLessThan(0.002);
      const n = mesh.normals!;
      expect(
        x * n[k * 3] + y * n[k * 3 + 1] + z * n[k * 3 + 2],
      ).toBeGreaterThan(radius - 0.002);
    }
    const a = i * 3,
      p = mesh.positions;
    const ux = p[a + 3] - p[a],
      uy = p[a + 4] - p[a + 1],
      uz = p[a + 5] - p[a + 2];
    const vx = p[a + 6] - p[a],
      vy = p[a + 7] - p[a + 1],
      vz = p[a + 8] - p[a + 2];
    expect(
      (uy * vz - uz * vy) * p[a] +
        (uz * vx - ux * vz) * p[a + 1] +
        (ux * vy - uy * vx) * p[a + 2],
    ).toBeGreaterThan(0);
    for (let j = 0; j < 3; j++) {
      const key = [keys[j], keys[(j + 1) % 3]].sort().join("/");
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  expect(new Set(edges.values())).toEqual(new Set([2]));
  expect(points.size - edges.size + mesh.vertexCount / 3).toBe(2);
  expect(() => grid.extract(0, mesh.vertexCount / 3 - 1)).toThrow(/budget/);
  expect(grid.extract(0, mesh.vertexCount / 3).positions).toEqual(
    mesh.positions,
  );
});
it("bounds grid and output memory and preserves the previous samples on invalid writes", () => {
  for (const resolution of [3, 257, NaN, 5.5])
    expect(() => new MarchingCubesField(resolution)).toThrow();
  const grid = new MarchingCubesField(8);
  grid.sample((x) => x);
  const saved = grid.values.slice();
  expect(() => grid.sample((x) => (x > 0 ? Infinity : 0))).toThrow();
  expect(() => grid.addBall(0.5, 0.5, 0.5, 1e39, 1)).toThrow();
  expect(() => grid.addBall(0.5, 0.5, 0.5, 1, 0)).toThrow();
  expect(grid.values).toEqual(saved);
  for (const limit of [NaN, -1, 1.5, 1_000_001])
    expect(() => grid.extract(0, limit)).toThrow();
  expect(() => grid.extract(NaN)).toThrow();
  grid.values[0] = Infinity;
  expect(() => grid.extract()).toThrow(/nonfinite/);
});

it("matches all three field planes and successive diagonal blur passes against r187", () => {
  const grid = new MarchingCubesField(9),
    three = reference(9, 3000);
  grid.sample((x, y, z) => x - y * z);
  three.field.set(grid.values);
  for (const [axis, method] of [
    ["x", "addPlaneX"],
    ["y", "addPlaneY"],
    ["z", "addPlaneZ"],
  ] as const) {
    for (const strength of [0.25, 4, -1]) {
      grid.addPlane(axis, strength, 2);
      three[method](strength, 2);
      expect(grid.values).toEqual(three.field);
    }
  }
  for (const intensity of [0, 0.35, 1, 1.5]) {
    grid.blur(intensity);
    three.blur(intensity);
    expect(grid.values).toEqual(three.field);
  }
  three.geometry.dispose();
});
it("preserves field samples when plane or blur calculations overflow", () => {
  const grid = new MarchingCubesField(4);
  grid.values[63] = 1e38;
  const before = grid.values.slice();
  for (const run of [
    () => grid.addPlane("x", 1e308, 1),
    () => grid.blur(1e308),
    () => grid.blur(NaN),
    () => grid.addPlane("x", 1, 0),
  ]) {
    expect(run).toThrow(RangeError);
    expect(grid.values).toEqual(before);
  }
});

it("projects the extracted surface UVs in r187 triangle order across field updates", () => {
  const grid = new MarchingCubesField(13);
  const material = new MeshBasicMaterial();
  const three = new MarchingCubes(13, material, true, false, 5000);
  for (const center of [0.3, 0.65]) {
    grid.reset();
    grid.addBall(center, 0.5, 0.6, 1, 6);
    three.reset();
    three.field.set(grid.values);
    three.update();
    const geometry = grid.extract(three.isolation, 5000, { uvs: true });
    expect(geometry.vertexCount).toBeGreaterThan(0);
    expect(geometry.uvs).toEqual(three.uvArray.slice(0, three.count * 2));
    geometry.dispose();
  }
  material.dispose();
  three.geometry.dispose();
});

it("matches normalized r187 flat-shaded gradients for each triangle", () => {
  const material = new MeshStandardMaterial({ flatShading: true });
  const three = new MarchingCubes(12, material, false, false, 4000);
  const grid = new MarchingCubesField(12);
  grid.addBall(0.45, 0.51, 0.37, 1.25, 4);
  grid.addBall(0.64, 0.48, 0.56, 0.75, 5);
  three.field.set(grid.values);
  three.update();
  const mesh = grid.extract(three.isolation, 4000, { flatShading: true });
  expect(mesh.vertexCount).toBe(three.count);
  expect(mesh.vertexCount).toBeGreaterThan(0);
  for (let i = 0; i < three.count * 3; i += 3) {
    const values = three.normalArray.subarray(i, i + 3);
    const length = Math.hypot(...values) || 1;
    for (let j = 0; j < 3; j++)
      expect(mesh.normals![i + j]).toBeCloseTo(values[j] / length, 5);
  }
  mesh.dispose();
  material.dispose();
  three.geometry.dispose();
});

it("matches r187 weighted palettes, carving colors and extracted RGB on every triangle", () => {
  const n = 15,
    field = new MarchingCubesField(n, { colors: true });
  const material = new MeshBasicMaterial(),
    three = new MarchingCubes(n, material, true, true, 12000);
  three.isolation = 6;
  for (const [x, y, z, strength, color] of [
    [0.36, 0.52, 0.48, 0.55, undefined],
    [0.64, 0.45, 0.5, 0.6, [-1.4, 0.33, -0.2]],
    [0.5, 0.55, 0.49, -0.035, 0xffa035],
    [0.51, 0.4, 0.46, 0.16, "rebeccapurple"],
  ] as const) {
    field.addBall(x, y, z, strength, 5, color);
    three.addBall(x, y, z, strength, 5, color as never);
  }
  // Edit neighboring endpoints independently, including linear HDR values outside 0..1.
  const i = (8 + n * (7 + n * 7)) * 3;
  field.palette!.set([1.6, -0.1, 0.3], i);
  three.palette.set([1.6, -0.1, 0.3], i);
  expect(field.palette).toEqual(three.palette);
  three.update();
  const g = field.extract(6, 12000, { uvs: true });
  expect(g.vertexCount).toBeGreaterThan(0);
  expect(g.vertexCount).toBe(three.count);
  const rgba = g.colors!;
  for (let v = 0; v < g.vertexCount; v++) {
    for (let c = 0; c < 3; c++)
      expect(rgba[4 * v + c]).toBeCloseTo(three.colorArray[3 * v + c], 6);
    expect(rgba[4 * v + 3]).toBe(1);
  }
  expect(g.uvs).toEqual(three.uvArray.subarray(0, three.count * 2));
  const retained = rgba.slice();
  field.reset();
  three.reset();
  expect(field.palette).toEqual(three.palette);
  expect(g.colors).toEqual(retained);
  expect(field.extract().colors).toHaveLength(0);
  three.geometry.dispose();
  material.dispose();
});
it("keeps scalar-only storage small and rejects invalid color changes atomically", () => {
  const scalar = new MarchingCubesField(8);
  scalar.addBall(0.5, 0.5, 0.5, 0.4, 1, 0xff0000);
  expect(scalar.palette).toBeUndefined();
  expect(scalar.extract(5).colors).toBeUndefined();
  const field = new MarchingCubesField(8, { colors: true });
  field.addBall(0.5, 0.5, 0.5, 0.4, 1, { r: 1, g: 2, b: 4 });
  const before = field.values.slice(),
    palette = field.palette!.slice();
  for (const color of [
    -1,
    0x1000000,
    [NaN, 0, 0] as const,
    { r: 1e100, g: 1, b: 1 },
  ]) {
    expect(() => field.addBall(0.5, 0.5, 0.5, 0.4, 1, color)).toThrow(
      RangeError,
    );
    expect(field.values).toEqual(before);
    expect(field.palette).toEqual(palette);
  }
  field.palette![0] = NaN;
  expect(() => field.extract()).toThrow(/palette/);
});

it("refreshes a fixed mesh across growth, removal and isolated cell edits like r187", () => {
  const n = 12,
    limit = 600,
    capacity = 3 * limit;
  const field = new MarchingCubesField(n, { colors: true });
  const material = new MeshBasicMaterial(),
    ref = new MarchingCubes(n, material, true, true, limit);
  const positions = new Float32Array(capacity * 3),
    normals = new Float32Array(capacity * 3);
  const uvs = new Float32Array(capacity * 2),
    colors = new Float32Array(capacity * 4);
  const target = new BufferGeometry({ positions, normals, uvs, colors });
  ref.isolation = 0.45;
  try {
    const counts = [];
    for (const count of [1, 3, 2, 0]) {
      field.reset();
      ref.reset();
      for (let i = 0; i < count; i++) {
        const x = 3 + i * 2,
          y = 4 + i,
          z = 5;
        field.setCell(x, y, z, 1 + i / 7);
        ref.setCell(x, y, z, 1 + i / 7);
        expect(field.getCell(x, y, z)).toBe(ref.getCell(x, y, z));
        field.palette!.set([0.3 * i, 0.8, 0.25], 3 * (x + n * (y + n * z)));
        ref.palette.set([0.3 * i, 0.8, 0.25], 3 * (x + n * (y + n * z)));
      }
      ref.update();
      const version = target.version;
      expect(field.extractInto(target, ref.isolation)).toBe(target);
      expect(target.version).toBe(version + 1);
      expect(target.drawRange.count).toBe(ref.count);
      expect(target.positions).toBe(positions);
      expect(target.normals).toBe(normals);
      expect(target.colors).toBe(colors);
      expect(target.uvs).toBe(uvs);
      counts.push(ref.count);
      const rgb = ref.geometry.getAttribute("color"),
        uv = ref.geometry.getAttribute("uv");
      for (let i = 0; i < ref.count; i++) {
        for (let j = 0; j < 3; j++) {
          expect(positions[3 * i + j]).toBeCloseTo(
            ref.positionArray[3 * i + j],
            6,
          );
          expect(colors[4 * i + j]).toBeCloseTo(rgb.array[3 * i + j], 6);
        }
        expect(uvs[2 * i]).toBeCloseTo(uv.getX(i), 6);
        expect(uvs[2 * i + 1]).toBeCloseTo(uv.getY(i), 6);
      }
    }
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[1]).toBeGreaterThan(counts[2]);
    expect(counts[2]).toBeGreaterThan(counts[0]);
    expect(counts[3]).toBe(0);
    field.setCell(4, 4, 4, 1);
    field.extractInto(target, ref.isolation, { flatShading: true });
    const retained = positions.slice(),
      v = target.version,
      drawCount = target.drawRange.count;
    field.palette![0] = NaN;
    expect(() => field.extractInto(target, ref.isolation)).toThrow(/palette/);
    expect(target.positions).toEqual(retained);
    expect(target.version).toBe(v);
    expect(target.drawRange.count).toBe(drawCount);
  } finally {
    target.dispose();
    ref.geometry.dispose();
    material.dispose();
  }
});

it("rejects out-of-range cell edits and preserves an undersized target", () => {
  const f = new MarchingCubesField(7);
  f.setCell(3, 3, 3, 1);
  for (const index of [-1, 7, 0.5, NaN]) {
    expect(() => f.setCell(index, 0, 0, 1)).toThrow();
    expect(() => f.getCell(0, index, 0)).toThrow();
    expect(() => f.getCell(0, 0, index)).toThrow();
  }
  expect(() => f.setCell(3, 3, 3, 1e100)).toThrow();
  expect(f.getCell(3, 3, 3)).toBe(1);
  const small = new BufferGeometry({
    positions: new Float32Array(9).fill(0.25),
    normals: new Float32Array(9),
  });
  const version = small.version;
  expect(() => f.extractInto(small, 0.5)).toThrow(/triangle budget/);
  expect(small.positions).toEqual(new Float32Array(9).fill(0.25));
  expect(small.version).toBe(version);
  small.dispose();
  expect(() => f.extractInto(small)).toThrow(/live/);
});

it("normalizes finite extreme field gradients before narrowing flat normals to float32", () => {
  const f = new MarchingCubesField(7);
  f.sample((x) => (x < 0 ? 3e38 : -3e38));
  const geometry = f.extract(0, 100, { flatShading: true });
  try {
    expect(geometry.vertexCount).toBeGreaterThan(0);
    expect(geometry.normals!.every(Number.isFinite)).toBe(true);
    expect(geometry.normals!.slice(0, 3)).toEqual(Float32Array.of(1, 0, 0));
  } finally {
    geometry.dispose();
  }
});
