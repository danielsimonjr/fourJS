import { expect, it } from "vitest";
import {
  constructionCount,
  ecefFromLatLonAlt,
  latLonAltFromEcef,
  LocalTangentFrame,
  Vector3,
  Wgs84Ellipsoid as earth,
} from "../src/index.js";

const origin = { lat: 0, lon: 0, alt: 0 };
const sphere = { semiMajorAxis: 10, firstEccentricitySquared: 0 };

it("recovers geodetic angles and height near poles and longitude discontinuities", () => {
  const out = { ...origin };
  for (const lat of [
    0,
    -1e-12,
    0.7,
    -1,
    Math.PI / 2 - 1e-12,
    -Math.PI / 2 + 1e-12,
  ])
    for (const lon of [-Math.PI + 1e-12, 0, Math.PI - 1e-12])
      for (const alt of [-300, 0, 1e-3, 35786000]) {
        const point = ecefFromLatLonAlt(
          { lat, lon, alt },
          earth,
          new Vector3(),
        );
        expect(latLonAltFromEcef(point, earth, out)).toBe(out);
        expect(out.lat).toBeCloseTo(lat, 14);
        expect(out.lon).toBeCloseTo(lon, 14);
        expect(out.alt).toBeCloseTo(alt, 7);
      }
  for (const sign of [-1, 1]) {
    latLonAltFromEcef({ x: 0, y: 0, z: sign * 12 }, sphere, out);
    expect(out).toEqual({ lat: (sign * Math.PI) / 2, lon: 0, alt: 2 });
  }
});

it("preserves output on ambiguous, non-finite or non-converging inverse inputs", () => {
  const out = { ...origin };
  for (const x of [0, 1, Infinity, NaN])
    expect(() => latLonAltFromEcef({ x, y: 0, z: 0 }, earth, out)).toThrow(
      RangeError,
    );
  expect(() =>
    latLonAltFromEcef(
      { x: 0.72, y: 0, z: 0.1 },
      { semiMajorAxis: 1, firstEccentricitySquared: 0.5 },
      out,
    ),
  ).toThrow(/converge/);
  expect(out).toEqual(origin);
});

it("maps equatorial offsets to east, up and signed north in scene units", () => {
  const base = { ...origin, alt: 2 };
  for (const mode of ["right", "left"] as const) {
    const frame = new LocalTangentFrame(base, sphere, mode, 100);
    const point = new Vector3(13, 2, 3);
    const before = constructionCount();
    expect(frame.toLocal(point, point)).toBe(point);
    expect([point.x, point.y, point.z]).toEqual([
      200,
      100,
      mode === "right" ? -300 : 300,
    ]);
    expect(frame.toEcef(point, point)).toBe(point);
    expect([point.x, point.y, point.z]).toEqual([13, 2, 3]);
    expect(constructionCount()).toBe(before);
  }
});

it("preserves millimeter offsets at the poles and antimeridian after rebasing", () => {
  for (const lat of [Math.PI / 2, -Math.PI / 2, -0.4])
    for (const lon of [Math.PI, 1.5]) {
      const site = { lat, lon, alt: 3800 };
      const frame = new LocalTangentFrame(site);
      const point = ecefFromLatLonAlt(site, earth, new Vector3());
      point.x -= Math.sin(lon) * 0.001;
      point.y += Math.cos(lon) * 0.001;
      site.lon = 0;
      const local = frame.toLocal(point, new Vector3());
      expect(local.x).toBeCloseTo(0.001, 8);
      expect(local.y).toBeCloseTo(0, 8);
      expect(local.z).toBeCloseTo(0, 8);
      local.set(1.234, 0.011, -0.007);
      frame.toEcef(local, point);
      frame.toLocal(point, local);
      expect(local.x).toBeCloseTo(1.234, 8);
      expect(local.y).toBeCloseTo(0.011, 8);
      expect(local.z).toBeCloseTo(-0.007, 8);
    }
});

it("validates the scale, axes and finite origin", () => {
  for (const bad of [NaN, 0, -1, Infinity]) {
    expect(() => new LocalTangentFrame(origin, earth, "right", bad)).toThrow(
      RangeError,
    );
    expect(
      () => new LocalTangentFrame(origin, { ...sphere, semiMajorAxis: bad }),
    ).toThrow(RangeError);
  }
  for (const key of ["lat", "lon", "alt"])
    expect(() => new LocalTangentFrame({ ...origin, [key]: Infinity })).toThrow(
      RangeError,
    );
  for (const e of [NaN, -0.1, 1])
    expect(
      () =>
        new LocalTangentFrame(origin, {
          ...sphere,
          firstEccentricitySquared: e,
        }),
    ).toThrow(RangeError);
});
