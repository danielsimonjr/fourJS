import { describe, expect, it } from "vitest";
import * as three from "three";

import { Matrix4, Vector2, Vector3, Vector4 } from "../src/index.js";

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
