import { it, expect, vi } from "vitest";
import { Vector3 } from "three";
import {
  RollerCoasterShadowGeometry,
  SkyGeometry,
} from "three/addons/misc/RollerCoaster.js";
import {
  rollerCoasterShadowGeometry,
  rollerCoasterSkyGeometry,
} from "../src/index.js";
it("matches r187 shadow winding and track projection across turns and changing height", () => {
  const curve = {
    getPointAt: (t) => new Vector3(4 * t, Math.sin(t * 8), Math.cos(t * 5)),
  };
  for (const steps of [1, 8, 32]) {
    const geometry = rollerCoasterShadowGeometry(curve, steps);
    const reference = new RollerCoasterShadowGeometry(curve, steps);
    for (const [i, value] of reference.attributes.position.array.entries())
      expect(geometry.positions[i]).toBeCloseTo(value, 6);
    geometry.dispose();
    reference.dispose();
  }
  expect(() => rollerCoasterShadowGeometry(curve, 0)).toThrow();
});
it("matches every r187 sky vertex with a seeded source", () => {
  function rng() {
    let state = 21;
    return () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  }
  // Three's BufferGeometry constructor draws random numbers for the UUID.
  const random = rng(),
    draws = [];
  const spy = vi.spyOn(Math, "random").mockImplementation(() => {
    const v = random();
    draws.push(v);
    return v;
  });
  let ref;
  try {
    ref = new SkyGeometry();
  } finally {
    spy.mockRestore();
  }
  const values = draws.slice(-400);
  const sky = rollerCoasterSkyGeometry(() => values.shift());
  expect(sky.positions).toEqual(ref.attributes.position.array);
  expect(rollerCoasterSkyGeometry(rng(), 0).vertexCount).toBe(0);
  expect(() => rollerCoasterSkyGeometry(rng(), -1)).toThrow();
  expect(() => rollerCoasterSkyGeometry(() => 1)).toThrow();
  ref.dispose();
  sky.dispose();
});

it("matches terrain hits, crossed triangles and linear tree colors from r187", async () => {
  const { PlaneGeometry, Mesh, MeshBasicMaterial } = await import("three");
  const { TreesGeometry } = await import("three/addons/misc/RollerCoaster.js");
  const { rollerCoasterTreesGeometry } = await import("../src/index.js");
  const terrain = new PlaneGeometry(250, 300).rotateX(-Math.PI / 2);
  const attr = terrain.attributes.position;
  for (let i = 0; i < attr.count; i++)
    attr.setY(i, 0.08 * attr.getX(i) - 0.04 * attr.getZ(i));
  const mesh = new Mesh(terrain, new MeshBasicMaterial());
  const draws = [];
  let seed = 31;
  const spy = vi.spyOn(Math, "random").mockImplementation(() => {
    const v = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    draws.push(v);
    return v;
  });
  let ref;
  try {
    ref = new TreesGeometry(mesh);
  } finally {
    spy.mockRestore();
  }
  const hits = ref.attributes.position.count / 6;
  expect(hits).toBeGreaterThan(0);
  expect(hits).toBeLessThan(2000);
  const values = draws.slice(-(4000 + 3 * hits));
  let at = 0;
  const result = rollerCoasterTreesGeometry(
    (x, z) =>
      Math.abs(x) <= 125 && Math.abs(z) <= 150 ? 0.08 * x - 0.04 * z : null,
    () => values[at++],
  );
  expect(at).toBe(values.length);
  expect(result.positions).toEqual(ref.attributes.position.array);
  const rgb = ref.attributes.color.array;
  for (let i = 0; i < result.vertexCount; i++) {
    for (let c = 0; c < 3; c++)
      expect(result.colors[i * 4 + c]).toBeCloseTo(rgb[i * 3 + c], 6);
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
  ref.dispose();
  result.dispose();
  terrain.dispose();
  mesh.material.dispose();
});

it("matches r187 low, banked and elevated support triangles and normals", async () => {
  const { RollerCoasterLiftersGeometry } =
    await import("three/addons/misc/RollerCoaster.js");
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
  const ref = new RollerCoasterLiftersGeometry(curve, 16),
    native = rollerCoasterSupportsGeometry(curve, 16);
  for (const [attribute, values] of [
    ["position", native.positions],
    ["normal", native.normals],
  ]) {
    const expected = ref.attributes[attribute].array;
    expect(values.length).toBe(expected.length);
    values.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 6));
  }
  native.dispose();
  ref.dispose();
});

it("matches all three banked rail profiles, alternating ties, normals and colors", async () => {
  const { RollerCoasterGeometry } =
    await import("three/addons/misc/RollerCoaster.js");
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
    const native = rollerCoasterTrackGeometry(curve, divisions),
      ref = new RollerCoasterGeometry(curve, divisions);
    expect(native.vertexCount).toBe(ref.attributes.position.count);
    for (const [name, values] of [
      ["position", native.positions],
      ["normal", native.normals],
    ]) {
      const other = ref.attributes[name].array;
      let max = 0;
      values.forEach((v, i) => {
        max = Math.max(max, Math.abs(v - other[i]));
      });
      expect(max).toBeLessThan(1e-6);
    }
    const rgb = ref.attributes.color.array;
    for (let i = 0; i < native.vertexCount; i++)
      expect(native.colors.slice(i * 4, i * 4 + 4)).toEqual(
        new Float32Array([...rgb.slice(i * 3, i * 3 + 3), 1]),
      );
    native.dispose();
    ref.dispose();
  }
});

it("keeps rail coordinates and normals finite on vertical segments and repeated samples", async () => {
  const { RollerCoasterGeometry } =
    await import("three/addons/misc/RollerCoaster.js");
  const { rollerCoasterTrackGeometry } = await import("../src/index.js");
  const curve = {
    getPointAt(t) {
      return new Vector3(0, Math.min(t, 0.5), 0);
    },
    getTangentAt() {
      return new Vector3(0, 1, 0);
    },
  };
  const native = rollerCoasterTrackGeometry(curve, 4),
    reference = new RollerCoasterGeometry(curve, 4);
  for (const [stream, out] of [
    ["position", native.positions],
    ["normal", native.normals],
  ]) {
    expect(out.every(Number.isFinite)).toBe(true);
    const expected = reference.attributes[stream].array;
    expect(out.every((v, i) => Math.abs(v - expected[i]) < 1e-6)).toBe(true);
  }
  native.dispose();
  reference.dispose();
});
