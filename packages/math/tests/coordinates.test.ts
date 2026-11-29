import { describe, expect, it, vi } from "vitest";

import { Cylindrical, Spherical, Vector3 } from "../src/index.js";

describe("Y-up coordinate conversions", () => {
  // Axes and a general point evaluated using Three.js r187.
  it.each([
    [0, 0, 0, 0, 0, 0, 0],
    [0, 2, 0, 2, 0, 0, 0],
    [0, -2, 0, 2, Math.PI, 0, 0],
    [1, 0, 0, 1, Math.PI / 2, Math.PI / 2, 1],
    [-1, 0, 0, 1, Math.PI / 2, -Math.PI / 2, 1],
    [0, 0, -1, 1, Math.PI / 2, Math.PI, 1],
    [3, -12, -4, 13, Math.acos(-12 / 13), Math.atan2(3, -4), 5],
  ])("converts (%s, %s, %s)", (x, y, z, radius, phi, theta, planarRadius) => {
    const v = new Vector3(x, y, z);
    const s = new Spherical();
    const c = new Cylindrical();
    s.onChanged = vi.fn();
    c.onChanged = vi.fn();
    expect(s.setFromVector3(v)).toBe(s);
    expect([s.radius, s.phi, s.theta]).toEqual([radius, phi, theta]);
    expect(c.setFromVector3(v)).toBe(c);
    expect([c.radius, c.theta, c.y]).toEqual([planarRadius, theta, y]);
    expect(s.onChanged).toHaveBeenCalledTimes(1);
    expect(c.onChanged).toHaveBeenCalledTimes(1);
  });

  it("preserves signed azimuth at the negative Z axis", () => {
    expect(new Cylindrical().setFromCartesianCoords(-0, 4, -1).theta).toBe(
      -Math.PI,
    );
    expect(new Spherical().setFromCartesianCoords(-0, 4, -1).theta).toBe(
      -Math.PI,
    );
  });

  it("clamps only the polar angle when making spherical coordinates safe", () => {
    const s = new Spherical(3, -1, 8);
    s.onChanged = vi.fn();
    expect(s.makeSafe()).toBe(s);
    expect([s.radius, s.phi, s.theta]).toEqual([3, 1e-6, 8]);
    expect(s.set(3, 5, 8).makeSafe().phi).toBe(Math.PI - 1e-6);
    expect(s.set(3, 2, 8).makeSafe().phi).toBe(2);
    expect(s.onChanged).toHaveBeenCalledTimes(5);
  });

  it("clones spherical coordinates independently and preserves subclasses", () => {
    class Orbit extends Spherical {}
    const s = new Orbit();
    expect([s.radius, s.phi, s.theta]).toEqual([1, 0, 0]);
    s.onChanged = vi.fn();
    const clone = s.set(2, 3, 4).clone();
    expect(clone).toBeInstanceOf(Orbit);
    s.set(0, 0, 0);
    expect([clone.radius, clone.phi, clone.theta]).toEqual([2, 3, 4]);
    expect(s.onChanged).toHaveBeenCalledTimes(2);
    expect(clone.onChanged).toBeUndefined();
  });

  it("clones cylindrical coordinates independently and preserves subclasses", () => {
    class Orbit extends Cylindrical {}
    const c = new Orbit();
    expect([c.radius, c.theta, c.y]).toEqual([1, 0, 0]);
    c.onChanged = vi.fn();
    const clone = c.set(2, 3, 4).clone();
    expect(clone).toBeInstanceOf(Orbit);
    c.set(0, 0, 0);
    expect([clone.radius, clone.theta, clone.y]).toEqual([2, 3, 4]);
    expect(c.onChanged).toHaveBeenCalledTimes(2);
    expect(clone.onChanged).toBeUndefined();
  });
});
