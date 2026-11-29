import { describe, it, expect } from "vitest";
import * as THREE from "three";
import {
  Box3,
  Vector3,
  Triangle,
  boxIntersectsTriangle,
} from "../src/index.js";
const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
const box = new Box3(p(-1, -1, -1), p(1, 1, 1));
describe("box/triangle separation", () => {
  it("counts contacts and rejects diagonal separation despite overlapping coordinate ranges", () => {
    expect(
      boxIntersectsTriangle(
        box,
        new Triangle(p(1, 1, 1), p(2, 1, 1), p(1, 2, 1)),
      ),
    ).toBe(true);
    expect(
      boxIntersectsTriangle(
        box,
        new Triangle(p(0, 3, 0), p(3, 0, 0), p(3, 3, 0)),
      ),
    ).toBe(false);
    expect(boxIntersectsTriangle(new Box3(), new Triangle())).toBe(false);
  });
  it("handles segment and point degeneracies and extreme units", () => {
    for (const scale of [1e-220, 1, 1e220]) {
      const b = new Box3(p(-scale, -scale, -scale), p(scale, scale, scale));
      expect(
        boxIntersectsTriangle(
          b,
          new Triangle(p(-2 * scale, 0, 0), p(3 * scale, 0, 0), p(0, 0, 0)),
        ),
      ).toBe(true);
      expect(
        boxIntersectsTriangle(
          b,
          new Triangle(
            p(0, 3 * scale, 0),
            p(3 * scale, 0, 0),
            p(3 * scale, 0, 0),
          ),
        ),
      ).toBe(false);
      expect(boxIntersectsTriangle(b, new Triangle())).toBe(true);
    }
  });
  it("agrees with r187 on 1000 seeded triangle/box pairs in both windings", () => {
    let seed = 34891;
    const value = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 6 - 3;
    };
    const vec = () => p(value(), value(), value());
    const reference = (v: Vector3) => new THREE.Vector3(v.x, v.y, v.z);
    let hits = 0;
    for (let i = 0; i < 1000; i++) {
      const center = vec(),
        extent = p(Math.abs(value()), Math.abs(value()), Math.abs(value()));
      const b = new Box3().setFromCenterAndSize(center, extent),
        t = new Triangle(vec(), vec(), vec());
      const expected = new THREE.Box3(
        reference(b.min),
        reference(b.max),
      ).intersectsTriangle(
        new THREE.Triangle(reference(t.a), reference(t.b), reference(t.c)),
      );
      expect(boxIntersectsTriangle(b, t)).toBe(expected);
      expect(boxIntersectsTriangle(b, new Triangle(t.c, t.b, t.a))).toBe(
        expected,
      );
      if (expected) hits++;
    }
    expect(hits).toBeGreaterThan(70);
    expect(hits).toBeLessThan(800);
  });
});
