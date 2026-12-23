import { it, expect } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  rollerCoasterShadowGeometry,
  rollerCoasterSkyGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** The seeded sequence that r187 drew from while each recording was made. */
function seeded(state) {
  return () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
it("matches r187 shadow winding and track projection across turns and changing height", () => {
  const curve = {
    getPointAt: (t) => new Vector3(4 * t, Math.sin(t * 8), Math.cos(t * 5)),
  };
  for (const steps of [1, 8, 32]) {
    const geometry = rollerCoasterShadowGeometry(curve, steps);
    const { position } = reference(`shadow with ${steps} steps`);
    expect(geometry.positions).toHaveLength(position.length);
    for (const [i, value] of position.entries())
      expect(geometry.positions[i]).toBeCloseTo(value, 6);
    geometry.dispose();
  }
  expect(() => rollerCoasterShadowGeometry(curve, 0)).toThrow();
});
it("matches every r187 sky vertex with a seeded source", () => {
  // Three r187 draws four numbers for the geometry UUID first.
  const skipped = 4;
  const random = seeded(21);
  for (let i = 0; i < skipped; i++) random();
  const sky = rollerCoasterSkyGeometry(random);
  expect(sky.positions).toEqual(reference("sky"));
  expect(rollerCoasterSkyGeometry(seeded(21), 0).vertexCount).toBe(0);
  expect(() => rollerCoasterSkyGeometry(seeded(21), -1)).toThrow();
  expect(() => rollerCoasterSkyGeometry(() => 1)).toThrow();
  sky.dispose();
});

it("matches terrain hits, crossed triangles and linear tree colors from r187", async () => {
  const { rollerCoasterTreesGeometry } = await import("../src/index.js");
  const ref = reference("trees");
  const hits = ref.position.length / 18;
  expect(hits).toBeGreaterThan(0);
  expect(hits).toBeLessThan(2000);
  // Three r187 draws four numbers for the geometry UUID first.
  const skipped = 4;
  const random = seeded(31);
  for (let i = 0; i < skipped; i++) random();
  let at = 0;
  const result = rollerCoasterTreesGeometry(
    (x, z) =>
      Math.abs(x) <= 125 && Math.abs(z) <= 150 ? 0.08 * x - 0.04 * z : null,
    () => {
      at++;
      return random();
    },
  );
  expect(at).toBe(4000 + 3 * hits);
  expect(result.positions).toEqual(ref.position);
  for (let i = 0; i < result.vertexCount; i++) {
    for (let c = 0; c < 3; c++)
      expect(result.colors[i * 4 + c]).toBeCloseTo(
        ref.treeColors[3 * Math.floor(i / 6) + c],
        6,
      );
    expect(result.colors[i * 4 + 3]).toBe(1);
  }
  expect(
    rollerCoasterTreesGeometry(
      () => 51,
      () => 0.5,
      1,
    ).vertexCount,
  ).toBe(0);
  expect(() =>
    rollerCoasterTreesGeometry(
      () => NaN,
      () => 0.5,
      1,
    ),
  ).toThrow();
  expect(() =>
    rollerCoasterTreesGeometry(
      () => 0,
      () => 0.5,
      -1,
    ),
  ).toThrow();
  result.dispose();
});

it("matches r187 low, banked and elevated support triangles and normals", async () => {
  const { rollerCoasterSupportsGeometry } = await import("../src/index.js");
  const sample = new Vector3();
  const curve = {
    getPointAt(t) {
      return sample.set(
        3 * Math.sin(2 * Math.PI * t),
        10 + 4 * Math.sin(2 * Math.PI * t),
        3 * Math.cos(2 * Math.PI * t),
      );
    },
    getTangentAt(t) {
      return sample
        .set(
          3 * Math.cos(2 * Math.PI * t),
          4 * Math.cos(2 * Math.PI * t),
          -3 * Math.sin(2 * Math.PI * t),
        )
        .normalize();
    },
  };
  const ref = reference("supports");
  const native = rollerCoasterSupportsGeometry(curve, 16);
  for (const [attribute, values] of [
    ["position", native.positions],
    ["normal", native.normals],
  ]) {
    const expected = ref[attribute];
    expect(values.length).toBe(expected.length);
    values.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 6));
  }
  native.dispose();
});

it("matches all three banked rail profiles, alternating ties, normals and colors", async () => {
  const { rollerCoasterTrackGeometry } = await import("../src/index.js");
  const curve = {
    getPointAt(t) {
      return new Vector3(4 * Math.sin(t * 6), 3 * t, 2 * Math.cos(t * 6));
    },
    getTangentAt(t) {
      return new Vector3(
        24 * Math.cos(t * 6),
        3,
        -12 * Math.sin(t * 6),
      ).normalize();
    },
  };
  for (const divisions of [1, 8, 17]) {
    const native = rollerCoasterTrackGeometry(curve, divisions);
    const ref = reference(`track with ${divisions} divisions`);
    expect(native.vertexCount).toBe(ref.position.length / 3);
    for (const [name, values] of [
      ["position", native.positions],
      ["normal", native.normals],
    ]) {
      const other = ref[name];
      let max = 0;
      values.forEach((v, i) => {
        max = Math.max(max, Math.abs(v - other[i]));
      });
      expect(max).toBeLessThan(1e-6);
    }
    const rgb = ref.color;
    for (let i = 0; i < native.vertexCount; i++)
      expect(native.colors.slice(i * 4, i * 4 + 4)).toEqual(
        new Float32Array([...rgb.slice(i * 3, i * 3 + 3), 1]),
      );
    native.dispose();
  }
});

it("keeps rail coordinates and normals finite on vertical segments and repeated samples", async () => {
  const { rollerCoasterTrackGeometry } = await import("../src/index.js");
  const curve = {
    getPointAt(t) {
      return new Vector3(0, Math.min(t, 0.5), 0);
    },
    getTangentAt() {
      return new Vector3(0, 1, 0);
    },
  };
  const native = rollerCoasterTrackGeometry(curve, 4);
  const ref = reference("vertical track");
  for (const [stream, out] of [
    ["position", native.positions],
    ["normal", native.normals],
  ]) {
    expect(out.every(Number.isFinite)).toBe(true);
    const expected = ref[stream];
    expect(out.every((v, i) => Math.abs(v - expected[i]) < 1e-6)).toBe(true);
  }
  native.dispose();
});
