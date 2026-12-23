import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LocalTangentFrame,
  Vector3,
  Wgs84Ellipsoid,
  ecefFromLatLonAlt,
  latLonAltFromEcef,
} from "fourJS/math";
import { recorded } from "../recorded.mjs";

const reference = recorded(import.meta.url);

test("inverse and tangent frames from recorded Earth-fixed points and normals", () => {
  const sites = reference("sites");
  assert.equal(sites.length, 126);
  for (const { site, ...earthFixed } of sites) {
    // Point on the site normal, plus the target offset by 2 east, 3 up and 4 north.
    const point = new Vector3(...earthFixed.point);
    const target = new Vector3(...earthFixed.target);
    const recovered = latLonAltFromEcef(point, Wgs84Ellipsoid, {});
    // native.test.mjs checks this forward conversion against Babylon.js.
    const roundTrip = ecefFromLatLonAlt(
      recovered,
      Wgs84Ellipsoid,
      new Vector3(),
    );
    assert.ok(point.distanceTo(roundTrip) < 1e-7);
    for (const mode of ["right", "left"]) {
      const frame = new LocalTangentFrame(site, Wgs84Ellipsoid, mode);
      const expected = new Vector3(2, 3, mode === "right" ? -4 : 4);
      const actual = frame.toLocal(target, new Vector3());
      assert.ok(expected.distanceTo(actual) < 1e-7);
      assert.ok(
        target.distanceTo(frame.toEcef(expected, new Vector3())) < 1e-7,
      );
    }
  }
});
