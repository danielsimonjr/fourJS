import { expect, it } from "vitest";
import {
  constructionCount,
  Halton2DSequence,
  latLonFromDegrees,
  latLonToNormal,
  ecefFromLatLonAlt,
  Wgs84Ellipsoid,
  Vector3,
} from "../src/index.js";

it("matches the Babylon.js 9.40.0 southern hemisphere WGS 84 fixture", () => {
  const site = { lat: 0, lon: 0, alt: 32 };
  const out = new Vector3();
  const initial = constructionCount();
  expect(latLonFromDegrees(-33.86, 151.21, site)).toBe(site);
  expect(site.alt).toBe(32);
  expect(latLonToNormal(site, out)).toBe(out);
  expect(out.x).toBeCloseTo(-0.7277561591942859, 14);
  expect(out.y).toBeCloseTo(0.39992194414047183, 14);
  expect(out.z).toBeCloseTo(-0.5571655152193883, 14);
  expect(ecefFromLatLonAlt(site, Wgs84Ellipsoid, out)).toBe(out);
  expect(out.x).toBeCloseTo(-4646582.43000976, 7);
  expect(out.y).toBeCloseTo(2553424.3242623894, 7);
  expect(out.z).toBeCloseTo(-3533579.7078766488, 7);
  expect(constructionCount()).toBe(initial);
});

it("clamps latitude only when projecting and accepts a custom sphere", () => {
  const out = { x: 0, y: 0, z: 0 };
  expect(Object.isFrozen(Wgs84Ellipsoid)).toBe(true);
  for (const sign of [-1, 1]) {
    const site = latLonFromDegrees(180 * sign, 720, {
      lat: 0,
      lon: 0,
      alt: -15,
    });
    expect(site.lat).toBe(Math.PI * sign);
    expect(site.lon).toBe(4 * Math.PI);
    expect(latLonToNormal(site, out).z).toBe(sign);
    ecefFromLatLonAlt(site, Wgs84Ellipsoid, out);
    expect(out.x).toBeCloseTo(0, 8);
    expect(out.z).toBeCloseTo(sign * (6356752.314245179 - 15), 7);
  }
  ecefFromLatLonAlt(
    { lat: 0, lon: Math.PI / 2, alt: 2 },
    { semiMajorAxis: 3, firstEccentricitySquared: 0 },
    out,
  );
  expect(out.y).toBe(5);
  expect(out.z).toBe(0);
});

it("cycles through centered base 2/3 Halton points with constant storage", () => {
  const before = constructionCount();
  const seq = new Halton2DSequence(4);
  for (const [x, y] of [
    [0, -1 / 6],
    [-1 / 4, 1 / 6],
    [1 / 4, -7 / 18],
    [-3 / 8, -1 / 18],
    [0, -1 / 6],
  ]) {
    expect(seq.x).toBe(x);
    expect(seq.y).toBeCloseTo(y, 14);
    expect(seq.next()).toBe(seq);
  }
  expect(constructionCount()).toBe(before + 1);
});

it("defers dimension changes until advancement and restarts on regeneration", () => {
  const seq = new Halton2DSequence(10, 5, 7, 2, 4);
  expect(seq.setDimensions(8, 16)).toBe(seq);
  expect(seq.x).toBeCloseTo((1 / 5 - 0.5) / 2, 14);
  expect(seq.y).toBeCloseTo((1 / 7 - 0.5) / 4, 14);
  seq.next();
  expect(seq.x).toBeCloseTo((2 / 5 - 0.5) / 8, 14);
  expect(seq.y).toBeCloseTo((2 / 7 - 0.5) / 16, 14);
  expect(seq.regenerate(1)).toBe(seq);
  expect(seq.x).toBeCloseTo((1 / 5 - 0.5) / 8, 14);
  expect(seq.next().y).toBeCloseTo((1 / 7 - 0.5) / 16, 14);
});

it("rejects invalid cycles, bases and divisors without damaging the active sequence", () => {
  const seq = new Halton2DSequence(2);
  for (const bad of [0, -1, NaN, Infinity]) {
    expect(() => seq.setDimensions(bad, 1)).toThrow(RangeError);
    expect(() => seq.setDimensions(1, bad)).toThrow(RangeError);
  }
  for (const bad of [0, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => seq.regenerate(bad)).toThrow(RangeError);
    expect(() => new Halton2DSequence(2, bad, 3)).toThrow(RangeError);
    expect(() => new Halton2DSequence(2, 2, bad)).toThrow(RangeError);
  }
  expect(() => new Halton2DSequence(2, 1)).toThrow(RangeError);
  expect(seq.next().x).toBe(-0.25);
});
