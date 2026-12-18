import assert from "node:assert/strict";
import { test } from "node:test";
import * as babylon from "@babylonjs/core";
import { math, geometry, animation } from "fourJS";

test("WGS84 forward conversion and geodetic normals", () => {
  assert.deepEqual(math.Wgs84Ellipsoid, babylon.Wgs84Ellipsoid);
  for (let lat = -120; lat <= 120; lat += 5)
    for (let lon = -360; lon <= 360; lon += 15)
      for (const alt of [-250, 0, 400000]) {
        const a = babylon.LatLonFromDegreesToRef(lat, lon, { alt });
        const b = math.latLonFromDegrees(lat, lon, { alt });
        assert.deepEqual(a, b);
        assert.deepEqual(
          babylon.LatLonToNormalToRef(a, {}),
          math.latLonToNormal(b, {}),
        );
        assert.deepEqual(
          babylon.EcefFromLatLonAltToRef(a, babylon.Wgs84Ellipsoid, {}),
          math.ecefFromLatLonAlt(b, math.Wgs84Ellipsoid, {}),
        );
      }
});
test("Halton dimensions, wrap and regeneration", () => {
  for (const bases of [
    [2, 3],
    [5, 7],
    [3, 11],
  ]) {
    const a = new babylon.Halton2DSequence(128, ...bases);
    const b = new math.Halton2DSequence(128, ...bases);
    for (let i = 0; i < 512; i++) {
      if (i === 200) for (const s of [a, b]) s.setDimensions(1280, 720);
      if (i === 300) for (const s of [a, b]) s.regenerate(33);
      assert.equal(a.x, b.x);
      assert.equal(a.y, b.y);
      a.next();
      b.next();
    }
  }
});
test("81 tiled grids with native winding", () => {
  for (const w of [1, 2, 5])
    for (const h of [1, 3, 4])
      for (const i of [1, 3, 5])
        for (const j of [1, 2, 4]) {
          const options = {
            xmin: -2,
            xmax: 6,
            zmin: 1,
            zmax: 5,
            subdivisions: { w, h },
            precision: { w: i, h: j },
          };
          const g = geometry.tiledGroundGeometry(options);
          const r = babylon.CreateTiledGroundVertexData(options);
          for (const name of ["positions", "normals", "uvs"]) {
            const expected = Float32Array.from(r[name]);
            assert.equal(g[name].length, expected.length);
            assert(
              g[name].every(
                (value, k) => Math.abs(value - expected[k]) <= 1e-6,
              ),
            );
          }
          assert.equal(g.indices.length, r.indices.length);
          for (let k = 0; k < r.indices.length; k += 6) {
            const [b, c, d, a, e, f] = r.indices.slice(k, k + 6);
            assert.deepEqual(Array.from(g.indices.slice(k, k + 6)), [
              a,
              f,
              e,
              b,
              d,
              c,
            ]);
          }
          g.dispose();
        }
});
test("mask membership and retention remain distinct", () => {
  for (const mode of ["Include", "Exclude"]) {
    const a = new babylon.AnimationGroupMask(
      ["arm", "arm"],
      babylon.AnimationGroupMaskMode[mode],
    );
    const b = new animation.AnimationGroupMask(
      ["arm", "arm"],
      animation.AnimationGroupMaskMode[mode],
    );
    for (const edit of [
      (m) => m.addTargetName("hand"),
      (m) => m.addTargetName(["elbow", "head"]),
      (m) => m.removeTargetName(["hand", "missing"]),
      (m) => m.removeTargetName("head"),
    ]) {
      for (const m of [a, b]) edit(m);
      for (const disabled of [true, false]) {
        a.disabled = b.disabled = disabled;
        for (const name of ["arm", "Arm", "hand", "head", "elbow", ""]) {
          assert.equal(b.hasTarget(name), a.hasTarget(name));
          assert.equal(b.retainsTarget(name), a.retainsTarget(name));
        }
      }
    }
  }
});
