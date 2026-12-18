import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EcefFromLatLonAltToRef,
  LatLonFromDegreesToRef,
  LatLonToNormalToRef,
  Wgs84Ellipsoid,
} from "@babylonjs/core/Maths/math.geospatial.functions.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { LocalTangentFrame, latLonAltFromEcef } from "fourJS/math";

test("inverse and tangent frames from Babylon Earth-fixed points and normals", () => {
  for (const lat of [-90, -89.999999, -40, 0, 45, 89.999999, 90])
    for (const lon of [-180, -90, 0, 30, 179.999999, 180])
      for (const alt of [-400, 0, 35786000]) {
        const site = LatLonFromDegreesToRef(lat, lon, { alt });
        const point = EcefFromLatLonAltToRef(
          site,
          Wgs84Ellipsoid,
          new Vector3(),
        );
        const recovered = latLonAltFromEcef(point, Wgs84Ellipsoid, {});
        const roundTrip = EcefFromLatLonAltToRef(
          recovered,
          Wgs84Ellipsoid,
          new Vector3(),
        );
        assert.ok(Vector3.Distance(point, roundTrip) < 1e-7);
        const up = LatLonToNormalToRef(site, new Vector3());
        const east = LatLonToNormalToRef(
          { lat: 0, lon: site.lon + Math.PI / 2 },
          new Vector3(),
        );
        const north = Vector3.Cross(up, east);
        const target = point
          .add(east.scale(2))
          .add(up.scale(3))
          .add(north.scale(4));
        for (const mode of ["right", "left"]) {
          const frame = new LocalTangentFrame(site, Wgs84Ellipsoid, mode);
          const expected = new Vector3(2, 3, mode === "right" ? -4 : 4);
          const actual = frame.toLocal(target, new Vector3());
          assert.ok(Vector3.Distance(expected, actual) < 1e-7);
          assert.ok(
            Vector3.Distance(target, frame.toEcef(expected, new Vector3())) <
              1e-7,
          );
        }
      }
});
