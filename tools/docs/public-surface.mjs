// Count names once across the pinned bundles. A class comparison covers only
// the behavior exercised by its fixture, never all of its methods.
import { createHash } from "node:crypto";
import * as three from "three";
import * as tsl from "three/tsl";
import * as webgpu from "three/webgpu";

const routes = { three, "three/webgpu": webgpu, "three/tsl": tsl };
const names = new Set(Object.values(routes).flatMap(Object.keys));
const vectorTest = "packages/math/tests/three-vector-arithmetic.test.ts";
const evidence = {
  CircleGeometry: "packages/geometry/tests/circle-sector.test.mjs",
  SphericalHarmonics3: vectorTest,
  StereoCamera: "packages/scene/tests/camera-family-ledger.test.mjs",
  Vector2: vectorTest,
  Vector3: vectorTest,
  Vector4: vectorTest,
};

/** Pin the actual spelling and membership of each route, including overlaps. */
export function publicSurface() {
  const bundles = {};
  for (const [route, api] of Object.entries(routes)) {
    const keys = Object.keys(api).sort();
    bundles[route] = {
      names: keys.length,
      sha256: createHash("sha256").update(JSON.stringify(keys)).digest("hex"),
    };
  }
  return {
    bundles,
    distinctNames: names.size,
    outsideTsl: names.size - Object.keys(tsl).length,
    comparedOutsideTsl: { ...evidence },
  };
}

/** Report invalid credits even when a spelling belongs to more than one route. */
export function publicSurfaceErrors(surface, credited, hasEvidence) {
  const errors = [];
  const expected = publicSurface();
  if (
    surface?.distinctNames !== 1332 ||
    names.size !== 1332 ||
    surface.outsideTsl !== expected.outsideTsl ||
    JSON.stringify(surface.bundles) !== JSON.stringify(expected.bundles)
  )
    errors.push("Public bundle inventory disagrees with r187");
  for (const name of Object.keys(credited))
    if (!Object.hasOwn(tsl, name))
      errors.push("Unknown three/tsl credit: " + name);
  if (!surface?.comparedOutsideTsl) errors.push("Missing non-TSL evidence map");
  for (const [name, path] of Object.entries(
    surface?.comparedOutsideTsl ?? {},
  )) {
    if (!names.has(name) || Object.hasOwn(tsl, name))
      errors.push("Invalid non-TSL credit: " + name);
    if (typeof path !== "string" || !hasEvidence(path, name))
      errors.push("Missing comparison evidence for " + name);
  }
  return errors;
}

/** Check recognized calls independently from behavioral credit. */
export function methodCoverageErrors(families, floors) {
  const errors = [];
  for (const [family, minimum] of Object.entries(floors)) {
    const row = families[family];
    if (
      !row ||
      row.ownMethods !== minimum.ownMethods ||
      row.methodsWithSite < minimum.methodsWithSite
    )
      errors.push(
        "Method inventory changed or call coverage regressed in " + family,
      );
  }
  for (const family of Object.keys(families))
    if (!Object.hasOwn(floors, family))
      errors.push("Untracked method family: " + family);
  return errors;
}
