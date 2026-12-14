import { describe, expect, it } from "vitest";
import * as three from "three";

import {
  Matrix3,
  Matrix4,
  Quaternion,
  Vector2,
  Vector3,
  Vector4,
} from "../src/index.js";

const dimensions = [
  [2, Vector2, three.Vector2],
  [3, Vector3, three.Vector3],
  [4, Vector4, three.Vector4],
];

for (const [dimension, Vector, Reference] of dimensions) {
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
        ["projectOnVector", (Type) => [new Type()]],
        ["projectOnPlane", (Type) => [new Type(-1, 2, 3)]],
        ["projectOnPlane", (Type) => [new Type()]],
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
          (Type) => {
            const matrix =
              Type === Vector ? new Matrix4() : new three.Matrix4();
            for (let i = 0; i < 16; i++) matrix.elements[i] = i - 3;
            return [matrix];
          },
        ],
      );
    }
    it.each(cases)(
      "matches Three.js for %s and notifies once after writing",
      (name, args) => {
        const actual = make(Vector);
        const reference = make(Reference);
        reference[name](...args(Reference, reference));
        const snapshots = [];
        actual.onChanged = () => snapshots.push(components(actual));
        expect(actual[name](...args(Vector, actual))).toBe(actual);
        expect(snapshots).toEqual([components(reference)]);
      },
    );

    it("reads and writes every supported index and rejects invalid indices before writing", () => {
      const actual = make(Vector);
      const reference = make(Reference);
      expect(actual[`isVector${dimension}`]).toBe(true);
      let changes = 0;
      actual.onChanged = () => changes++;
      for (let i = 0; i < dimension; i++) {
        expect(actual.setComponent(i, -10 * i)).toBe(actual);
        expect(actual.getComponent(i)).toBe(
          reference.setComponent(i, -10 * i).getComponent(i),
        );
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
      expect(components(actual)).toEqual(components(reference));
    });

    it("matches read-only magnitude, angle and equality queries", () => {
      const a = make(Vector);
      const b = make(Reference);
      a.onChanged = () => {
        throw new Error("query mutated its receiver");
      };
      expect(a.manhattanLength()).toBe(b.manhattanLength());
      expect(a.equals(make(Vector))).toBe(true);
      expect(a.equals(new Vector(0, 0, 0, 0))).toBe(false);
      if (dimension === 2) expect(a.angle()).toBe(b.angle());
      if (dimension < 4) {
        for (const values of [
          [1, 2, 3],
          [0, 0, 0],
        ]) {
          expect(a.angleTo(new Vector(...values))).toBe(
            b.angleTo(new Reference(...values)),
          );
          expect(a.manhattanDistanceTo(new Vector(...values))).toBe(
            b.manhattanDistanceTo(new Reference(...values)),
          );
        }
      }
    });
  });
}

for (const [dimension, Vector, Reference] of dimensions) {
  describe(`Vector${dimension} interop`, () => {
    it("round-trips typed arrays, positive offsets, attribute getters and iteration", () => {
      const data = Float32Array.from([0.5, 1, 2, 3, 4, 5.25, 6, 7, 8, 9]);
      const actual = new Vector();
      const reference = new Reference();
      let changes = 0;
      actual.onChanged = () => changes++;
      const attribute = new three.BufferAttribute(data, dimension);
      for (const [name, source, offset] of [
        ["fromArray", data, 1],
        ["fromBufferAttribute", attribute, 1],
      ]) {
        expect(actual[name](source, offset)).toBe(actual);
        reference[name](source, offset);
        expect([...actual]).toEqual([...reference]);
        expect(actual.toArray()).toEqual(reference.toArray());
        expect(actual.toArray(undefined, 2)).toEqual(
          reference.toArray(undefined, 2),
        );
        const target = new Float64Array(8);
        expect(actual.toArray(target, 2)).toBe(target);
        expect(target).toEqual(reference.toArray(new Float64Array(8), 2));
      }
      expect(changes).toBe(2);
    });
    if (dimension !== 3) {
      it("maps width and height to the Three.js components", () => {
        const actual = new Vector(1, 2, 3, 4);
        const reference = new Reference(1, 2, 3, 4);
        let changes = 0;
        actual.onChanged = () => changes++;
        for (const key of ["width", "height"]) {
          expect(actual[key]).toBe(reference[key]);
          actual[key] = reference[key] = -9;
          expect([...actual]).toEqual([...reference]);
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
  const m3ref = new three.Matrix3().fromArray(values);
  const m4ref = new three.Matrix4().fromArray(values);
  const quaternion = new Quaternion(0, 0.5, 0, Math.sqrt(0.75));
  const qref = new three.Quaternion(0, 0.5, 0, Math.sqrt(0.75));
  const color = new three.Color(0.12, 0.34, 0.56);
  const euler = new three.Euler(-1.2, 3.5, -0.1, "YZX");
  /** @type {Array<[number, string, unknown[], unknown[]]>} */
  const cases = [
    [2, "applyMatrix3", [m3], [m3ref]],
    [3, "applyMatrix3", [m3], [m3ref]],
    [3, "applyNormalMatrix", [m3], [m3ref]],
    [
      3,
      "applyNormalMatrix",
      [new Matrix3().fromArray(Array(9).fill(0))],
      [new three.Matrix3().fromArray(Array(9).fill(0))],
    ],
    [3, "applyQuaternion", [quaternion], [qref]],
    [3, "setFromMatrixScale", [m4], [m4ref]],
    [3, "setFromMatrixPosition", [m4], [m4ref]],
    [3, "setFromMatrixColumn", [m4, 2], [m4ref, 2]],
    [3, "setFromMatrix3Column", [m3, 1], [m3ref, 1]],
    [3, "setFromColor", [color], [color]],
    [3, "setFromEuler", [euler], [euler]],
    [4, "setFromMatrixPosition", [m4], [m4ref]],
    [4, "setAxisAngleFromQuaternion", [quaternion], [qref]],
    [
      4,
      "setAxisAngleFromQuaternion",
      [new Quaternion()],
      [new three.Quaternion()],
    ],
  ];
  it.each(cases)(
    "Vector%i.%s reports a single final value",
    (dim, name, args, referenceArgs) => {
      const [, Vector, Reference] = dimensions[dim - 2];
      const actual = new Vector(2, -3, 4, 1);
      const expected = new Reference(2, -3, 4, 1)[name](...referenceArgs);
      const snapshots = [];
      actual.onChanged = () => snapshots.push([...actual]);
      expect(actual[name](...args)).toBe(actual);
      expect(snapshots).toHaveLength(1);
      for (let i = 0; i < dim; i++)
        expect(snapshots[0][i]).toBeCloseTo(expected.getComponent(i), 14);
    },
  );
});

it("rotates around a distant center before adding back its translation", () => {
  const center = 1e16;
  const angle = Math.PI / 3;
  const actual = new Vector2(center + 2, 7).rotateAround(
    new Vector2(center, 0),
    angle,
  );
  const expected = new three.Vector2(center + 2, 7).rotateAround(
    new three.Vector2(center, 0),
    angle,
  );
  expect([...actual]).toEqual([...expected]);
});

it("keeps signed zero when projecting onto a plane with a zero normal", () => {
  const actual = new Vector3(-0, 0, -0).projectOnPlane(new Vector3());
  const expected = new three.Vector3(-0, 0, -0).projectOnPlane(
    new three.Vector3(),
  );
  expect([...actual]).toEqual([...expected]);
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
