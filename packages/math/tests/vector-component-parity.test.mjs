import { describe, expect, it } from "vitest";

import {
  Euler,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector2,
  Vector3,
  Vector4,
} from "../src/index.js";
import { attribute } from "./r187-components.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const dimensions = [
  [2, Vector2],
  [3, Vector3],
  [4, Vector4],
];

for (const [dimension, Vector] of dimensions) {
  describe(`Vector${dimension} component operations`, () => {
    const make = (Type) => new Type(-1.8, 2.5, -3.25, 4.1);
    const components = (v) =>
      Array.from({ length: dimension }, (_, i) => v.getComponent(i));
    // Run identical calls on the public classes, including aliasing the receiver as an input.
    const cases = [
      ["setScalar", () => [2]],
      ["addScalar", () => [2.1]],
      ["subScalar", () => [2.1]],
      ["addVectors", (Type, v) => [new Type(1, 2, 3, 4), v]],
      ["subVectors", (Type, v) => [new Type(1, 2, 3, 4), v]],
      ["divide", (Type) => [new Type(0, -2, 3, 4)]],
      ["clamp", (Type) => [new Type(-1, -2, -3, -4), new Type(1, 2, 3, 4)]],
      ["clampScalar", () => [-2, 2]],
      ["floor", () => []],
      ["ceil", () => []],
      ["round", () => []],
      ["roundToZero", () => []],
      ["setLength", () => [5]],
      ["clampLength", () => [0, 2]],
      ["lerpVectors", (Type, v) => [new Type(3, 4, 5, 6), v, 1.4]],
    ];
    if (dimension === 2)
      cases.push(["rotateAround", (Type) => [new Type(4, 6), 0.8]]);
    if (dimension === 3) {
      cases.push(
        ["multiplyVectors", (Type, v) => [new Type(0, 2, -3), v]],
        ["crossVectors", (Type, v) => [new Type(5, 6, 2), v]],
        ["projectOnVector", (Type) => [new Type(1, -5, 8)]],
        ["projectOnVector", (Type) => [new Type()], "zero length"],
        ["projectOnPlane", (Type) => [new Type(-1, 2, 3)]],
        ["projectOnPlane", (Type) => [new Type()], "zero length"],
        ["reflect", (Type) => [new Type(0, -1, 0)]],
        ["setFromSpherical", () => [{ radius: 3, phi: -0.4, theta: 2.1 }]],
        ["setFromSphericalCoords", () => [3, 1.5, -0.3]],
        ["setFromCylindrical", () => [{ radius: -4, theta: 1.4, y: -7 }]],
        ["setFromCylindricalCoords", () => [4, -1.2, 3]],
      );
    }
    if (dimension === 4) {
      cases.push(
        ["multiply", (Type) => [new Type(2, 3, -4, 5)]],
        ["addScaledVector", (Type, v) => [v, 2]],
        ["min", (Type) => [new Type(1, 2, 3, 4)]],
        ["max", (Type) => [new Type(1, 2, 3, 4)]],
        ["negate", () => []],
        [
          "applyMatrix4",
          () => {
            const matrix = new Matrix4();
            for (let i = 0; i < 16; i++) matrix.elements[i] = i - 3;
            return [matrix];
          },
        ],
      );
    }
    it.each(cases)(
      "matches Three.js for %s and notifies once after writing",
      (name, args, variant = "") => {
        const r187 = recording.inOrder(
          `Vector${dimension}.${name} ${variant}`.trim(),
        );

        const actual = make(Vector);
        const snapshots = [];
        actual.onChanged = () => snapshots.push(components(actual));
        expect(actual[name](...args(Vector, actual))).toBe(actual);
        expect(snapshots).toEqual(r187("components"));
      },
    );

    it("reads and writes every supported index and rejects invalid indices before writing", () => {
      const r187 = recording.inOrder(
        `Vector${dimension} component operations reads and writes every supported index`,
      );

      const actual = make(Vector);
      expect(actual[`isVector${dimension}`]).toBe(true);
      let changes = 0;
      actual.onChanged = () => changes++;
      for (let i = 0; i < dimension; i++) {
        expect(actual.setComponent(i, -10 * i)).toBe(actual);
        expect(actual.getComponent(i)).toBe(r187("getComponent"));
      }
      for (const index of [-1, dimension, 0.5, NaN]) {
        expect(() => actual.setComponent(index, 5)).toThrow(
          /index is out of range/,
        );
        expect(() => actual.getComponent(index)).toThrow(
          /index is out of range/,
        );
      }
      expect(changes).toBe(dimension);
      expect(components(actual)).toEqual(r187("components"));
    });

    it("matches read-only magnitude, angle and equality queries", () => {
      const r187 = recording.inOrder(
        `Vector${dimension} component operations read-only magnitude, angle and equality`,
      );

      const a = make(Vector);
      a.onChanged = () => {
        throw new Error("query mutated its receiver");
      };
      expect(a.manhattanLength()).toBe(r187("manhattanLength"));
      expect(a.equals(make(Vector))).toBe(true);
      expect(a.equals(new Vector(0, 0, 0, 0))).toBe(false);
      if (dimension === 2) expect(a.angle()).toBe(r187("angle"));
      if (dimension < 4) {
        for (const values of [
          [1, 2, 3],
          [0, 0, 0],
        ]) {
          expect(a.angleTo(new Vector(...values))).toBe(r187("angleTo"));
          expect(a.manhattanDistanceTo(new Vector(...values))).toBe(
            r187("manhattanDistanceTo"),
          );
        }
      }
    });
  });
}

for (const [dimension, Vector] of dimensions) {
  describe(`Vector${dimension} interop`, () => {
    it("round-trips typed arrays, positive offsets, attribute getters and iteration", () => {
      const r187 = recording.inOrder(
        `Vector${dimension} interop round-trips typed arrays, positive offsets`,
      );

      const data = Float32Array.from([0.5, 1, 2, 3, 4, 5.25, 6, 7, 8, 9]);
      const actual = new Vector();
      let changes = 0;
      actual.onChanged = () => changes++;
      const packed = attribute(data, dimension);
      for (const [name, source, offset] of [
        ["fromArray", data, 1],
        ["fromBufferAttribute", packed, 1],
      ]) {
        expect(actual[name](source, offset)).toBe(actual);
        expect([...actual]).toEqual(r187("value"));
        expect(actual.toArray()).toEqual(r187("reference"));
        expect(actual.toArray(undefined, 2)).toEqual(r187("reference 2"));
        const target = new Float64Array(8);
        expect(actual.toArray(target, 2)).toBe(target);
        expect(target).toEqual(r187("reference 3"));
      }
      expect(changes).toBe(2);
    });
    if (dimension !== 3) {
      it("maps width and height to the Three.js components", () => {
        const r187 = recording.inOrder(
          `Vector${dimension} interop maps width and height to the Three.js`,
        );

        const actual = new Vector(1, 2, 3, 4);
        let changes = 0;
        actual.onChanged = () => changes++;
        for (const key of ["width", "height"]) {
          expect(actual[key]).toBe(r187("key"));
          actual[key] = -9;
          expect([...actual]).toEqual(r187("value"));
        }
        expect(changes).toBe(2);
      });
    }
  });
}

describe("matrix, color, Euler and quaternion conversions", () => {
  const values = [2, -3, 4, -1, 0, 1, 5, 2, -3, -2, 1, 1, 9, -1, 3, 5];
  const m3 = new Matrix3();
  m3.elements.set(values.slice(0, 9));
  const m4 = new Matrix4().fromArray(values);
  const quaternion = new Quaternion(0, 0.5, 0, Math.sqrt(0.75));
  /** @type {Array<[number, string, string, unknown[]]>} */
  const cases = [
    [2, "applyMatrix3", "", [m3]],
    [3, "applyMatrix3", "", [m3]],
    [3, "applyNormalMatrix", "", [m3]],
    [
      3,
      "applyNormalMatrix",
      " with a zero matrix",
      [new Matrix3().fromArray(Array(9).fill(0))],
    ],
    [3, "applyQuaternion", "", [quaternion]],
    [3, "setFromMatrixScale", "", [m4]],
    [3, "setFromMatrixPosition", "", [m4]],
    [3, "setFromMatrixColumn", "", [m4, 2]],
    [3, "setFromMatrix3Column", "", [m3, 1]],
    [3, "setFromColor", "", [{ r: 0.12, g: 0.34, b: 0.56 }]],
    [3, "setFromEuler", "", [new Euler(-1.2, 3.5, -0.1, "YZX")]],
    [4, "setFromMatrixPosition", "", [m4]],
    [4, "setAxisAngleFromQuaternion", "", [quaternion]],
    [4, "setAxisAngleFromQuaternion", " at the identity", [new Quaternion()]],
  ];
  it.each(cases)(
    "Vector%i.%s%s reports a single final value",
    (dim, name, variant, args) => {
      const r187 = recording.inOrder(`Vector ${dim} ${name} ${variant}`);

      const Vector = [Vector2, Vector3, Vector4][dim - 2];
      const actual = new Vector(2, -3, 4, 1);
      const snapshots = [];
      actual.onChanged = () => snapshots.push([...actual]);
      expect(actual[name](...args)).toBe(actual);
      expect(snapshots).toHaveLength(1);
      for (let i = 0; i < dim; i++)
        expect(snapshots[0][i]).toBeCloseTo(r187("getComponent"), 14);
    },
  );
});

it("rotates around a distant center before adding back its translation", () => {
  const r187 = recording.inOrder("rotates around a distant center before");

  const center = 1e16;
  const angle = Math.PI / 3;
  const actual = new Vector2(center + 2, 7).rotateAround(
    new Vector2(center, 0),
    angle,
  );
  expect([...actual]).toEqual(r187("value"));
});

it("keeps signed zero when projecting onto a plane with a zero normal", () => {
  const actual = new Vector3(-0, 0, -0).projectOnPlane(new Vector3());
  expect([...actual]).toEqual([-0, 0, -0]);
});

it("reads representable basis lengths even when squaring would overflow or underflow", () => {
  const matrix = new Matrix4().makeScale(1e-200, -1e200, 1);
  expect(new Vector3().setFromMatrixScale(matrix).toArray()).toEqual([
    1e-200, 1e200, 1,
  ]);
});

for (const V of [Vector2, Vector3]) {
  it.each([1e100, 1e-100, 1e308, 1e-308])(
    "keeps " + V.name + " angles stable at magnitude %s",
    (x) => {
      const v = new V(x, 0, 0);
      expect(v.angleTo(v)).toBe(0);
      expect(v.angleTo(new V(-x, 0, 0))).toBe(Math.PI);
      expect(v.angleTo(new V(0, x, 0))).toBe(Math.PI / 2);
      expect(v.angleTo(new V())).toBe(Math.PI / 2);
    },
  );
}
it("retains tiny non-axis components alongside a large operand", () => {
  expect(
    new Vector3(0, 1e-160, 1e-160).angleTo(new Vector3(0, 1e150, 0)),
  ).toBeCloseTo(Math.PI / 4, 14);
  expect(
    new Vector2(1e150, 0).angleTo(new Vector2(1e-160, 1e-160)),
  ).toBeCloseTo(Math.PI / 4, 14);
});
