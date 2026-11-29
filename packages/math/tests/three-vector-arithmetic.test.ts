import * as three from "three";
import { describe, expect, it } from "vitest";

import { Vector2, Vector3, Vector4 } from "../src/index.js";

describe("Three.js r187 vector arithmetic", () => {
  for (const [Vector, Reference] of [
    [Vector2, three.Vector2],
    [Vector3, three.Vector3],
    [Vector4, three.Vector4],
  ] as const) {
    it(`matches scalar arithmetic for ${Vector.name}`, () => {
      for (const divisor of [3, 0, -0, Infinity]) {
        const actual = new Vector(6, -3, 0, 9);
        const reference = new Reference(6, -3, 0, 9);
        let notifications = 0;
        actual.onChanged = () => notifications++;
        expect(actual.multiplyScalar(-2).divideScalar(divisor)).toBe(actual);
        reference.multiplyScalar(-2).divideScalar(divisor);
        for (const component of reference.toArray().keys()) {
          const key = (["x", "y", "z", "w"] as const)[component]!;
          expect(Reflect.get(actual, key)).toBe(Reflect.get(reference, key));
        }
        expect(notifications).toBe(2);
      }
    });
  }

  it("supports aliased scaled addition and squared distances in 2D and 3D", () => {
    const a = new Vector2(2, -3);
    const b = new three.Vector2(2, -3);
    a.addScaledVector(a, -4);
    b.addScaledVector(b, -4);
    expect([a.x, a.y]).toEqual(b.toArray());
    expect(a.distanceToSquared(new Vector2(1, 2))).toBe(
      b.distanceToSquared(new three.Vector2(1, 2)),
    );

    const c = new Vector3(2, -3, 5);
    const d = new three.Vector3(2, -3, 5);
    c.addScaledVector(c, -4);
    d.addScaledVector(d, -4);
    expect([c.x, c.y, c.z]).toEqual(d.toArray());
    expect(c.distanceToSquared(new Vector3(1, 2, 3))).toBe(
      d.distanceToSquared(new three.Vector3(1, 2, 3)),
    );
  });
});
