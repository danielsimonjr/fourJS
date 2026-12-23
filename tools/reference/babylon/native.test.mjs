import assert from "node:assert/strict";
import { test } from "node:test";
import { math, geometry, animation } from "fourJS";
import { recorded } from "../recorded.mjs";

const reference = recorded(import.meta.url);

test("WGS84 forward conversion and geodetic normals", () => {
  assert.deepEqual({ ...math.Wgs84Ellipsoid }, reference("ellipsoid"));
  const latitudes = reference("latitudes"),
    longitudes = reference("longitudes");
  // The z components do not depend on longitude and are stored once per latitude.
  const normalXy = reference("normal xy"),
    normalZ = reference("normal z"),
    ecefXy = reference("ecef xy"),
    ecefZ = reference("ecef z");
  let n = 0,
    e = 0;
  for (const [i, lat] of latitudes.entries())
    for (const [j, lon] of longitudes.entries()) {
      const normal = {
        x: normalXy[n++],
        y: normalXy[n++],
        z: normalZ[i],
      };
      for (const [k, alt] of [-250, 0, 400000].entries()) {
        const site = math.latLonFromDegrees(-120 + 5 * i, -360 + 15 * j, {
          alt,
        });
        assert.deepEqual(site, { alt, lat, lon });
        assert.deepEqual(math.latLonToNormal(site, {}), normal);
        assert.deepEqual(
          math.ecefFromLatLonAlt(site, math.Wgs84Ellipsoid, {}),
          { x: ecefXy[e++], y: ecefXy[e++], z: ecefZ[3 * i + k] },
        );
      }
    }
  assert.equal(e, 2 * 49 * 49 * 3);
  assert.equal(e, ecefXy.length);
});
test("Halton dimensions, wrap and regeneration", () => {
  for (const bases of [
    [2, 3],
    [5, 7],
    [3, 11],
  ]) {
    const points = reference(`Halton ${bases}`);
    const sequence = new math.Halton2DSequence(128, ...bases);
    for (let i = 0; i < 512; i++) {
      if (i === 200) sequence.setDimensions(1280, 720);
      if (i === 300) sequence.regenerate(33);
      assert.equal(sequence.x, points[2 * i]);
      assert.equal(sequence.y, points[2 * i + 1]);
      sequence.next();
    }
  }
});
test("81 tiled grids with native winding", () => {
  for (const w of [1, 2, 5])
    for (const h of [1, 3, 4])
      for (const i of [1, 3, 5])
        for (const j of [1, 2, 4]) {
          const g = geometry.tiledGroundGeometry({
            xmin: -2,
            xmax: 6,
            zmin: 1,
            zmax: 5,
            subdivisions: { w, h },
            precision: { w: i, h: j },
          });
          // Every tile has the same UVs and index pattern. Heights are 0 and normals +Y.
          const xz = reference(`ground ${w}x${h} tiles of ${i}x${j} xz`);
          const tile = reference(`ground tile ${i}x${j}`);
          const vertices = (i + 1) * (j + 1);
          const expected = { positions: [], normals: [], uvs: [], indices: [] };
          for (let v = 0; v < w * h * vertices; v++) {
            expected.positions.push(xz[2 * v], 0, xz[2 * v + 1]);
            expected.normals.push(0, 1, 0);
          }
          for (let t = 0; t < w * h; t++) {
            expected.uvs.push(...tile.uvs);
            expected.indices.push(
              ...tile.indices.map((index) => index + t * vertices),
            );
          }
          assert.equal(xz.length, 2 * w * h * vertices);
          for (const name of ["positions", "normals", "uvs"]) {
            assert.equal(g[name].length, expected[name].length);
            assert(
              g[name].every(
                (value, k) => Math.abs(value - expected[name][k]) <= 1e-6,
              ),
            );
          }
          assert.equal(g.indices.length, expected.indices.length);
          for (let k = 0; k < expected.indices.length; k += 6) {
            const [b, c, d, a, e, f] = expected.indices.slice(k, k + 6);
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
    const states = reference(`${mode} mask`);
    const mask = new animation.AnimationGroupMask(
      ["arm", "arm"],
      animation.AnimationGroupMaskMode[mode],
    );
    for (const edit of [
      () => mask.addTargetName("hand"),
      () => mask.addTargetName(["elbow", "head"]),
      () => mask.removeTargetName(["hand", "missing"]),
      () => mask.removeTargetName("head"),
    ]) {
      edit();
      for (const disabled of [true, false]) {
        mask.disabled = disabled;
        const { has, retains } = states.shift();
        for (const name of ["arm", "Arm", "hand", "head", "elbow", ""]) {
          assert.equal(mask.hasTarget(name), has.includes(name));
          assert.equal(mask.retainsTarget(name), retains.includes(name));
        }
      }
    }
    assert.equal(states.length, 0);
  }
});
