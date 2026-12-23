# Babylon.js math parity

This review compares `@babylonjs/core@9.40.0` against `@fourjs/math`, available through the fourJS `/math` subpath. The differential checks use results recorded from that version. No Babylon package is installed. FourJS uses radians, right-handed Y-up scene space, mutable values and explicit result storage. See [the math package](../packages/math/README.md) and [§7b](SPECIFICATION.md).

## Reviewed operations

| Babylon.js reference                                                                                                     | fourJS entry                                                               | Evidence and limits                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [Halton2DSequence](https://unpkg.com/@babylonjs/core@9.40.0/Maths/halton2DSequence.js)                                   | [Halton2DSequence](../packages/math/src/halton-2d-sequence.ts)             | Constructor exposes centered sample 1. `next()` wraps, `setDimensions()` applies on the next sample and `regenerate()` immediately resets. |
| [Wgs84Ellipsoid and LatLonFromDegreesToRef](https://unpkg.com/@babylonjs/core@9.40.0/Maths/math.geospatial.functions.js) | [Wgs84Ellipsoid and latLonFromDegrees](../packages/math/src/geospatial.ts) | Frozen WGS 84 axes in meters. Degree conversion writes radians and preserves altitude and longitude turns.                                 |
| LatLonToNormalToRef                                                                                                      | latLonToNormal                                                             | Unit geodetic up. Near the poles latitude saturates. At middle latitudes this generally differs from the normalized position vector.       |
| EcefFromLatLonAltToRef                                                                                                   | ecefFromLatLonAlt                                                          | Forward Earth-centered, Earth-fixed coordinates. Accepts custom semi-major axis and squared first eccentricity. Altitude uses axis units.  |

The sequence stores only the current point and parameters. Each step costs logarithmic time in the sample index. FourJS mutators return the sequence for chaining. Invalid counts, bases and dimensions throw `RangeError` before changing state. Parity covers positive safe integer counts, safe integer bases ≥ 2 and positive finite dimensions at the tested sizes. The light mapper already uses a private centered Halton helper with inverted vertical offset in [light-mapper.ts](../packages/render/src/light-mapper.ts). Its accumulation, sign and scheduling remain unchanged.

## Local coordinates and inverse conversion

[#1758](https://github.com/danielsimonjr/fourJS/issues/1758) extends Babylon's forward results with [native inverse and tangent frame operations](../packages/math/src/geospatial.ts). The recorded Babylon geospatial results supply the forward oracle. These extensions have their own fourJS API.

ECEF has +Z north and +X on the equator at zero longitude. Keep Earth-scale coordinates in double precision until after subtracting the local origin. Each `LocalTangentFrame` captures an origin, handedness and scale. The default axes are east, up and south, matching right-handed Y-up. Select `"left"` for east, up and north. At zero latitude and longitude, the ECEF difference maps to `(dy, dx, -dz)` or `(dy, dx, dz)` respectively before scaling. At the poles the supplied longitude fixes the east direction. This conversion operates on positions only. Mesh winding, camera projection and scene transforms remain the caller's responsibility.

```ts
import {
  LocalTangentFrame,
  Vector3,
  Wgs84Ellipsoid,
  ecefFromLatLonAlt,
  latLonAltFromEcef,
  latLonFromDegrees,
} from "fourJS/math";

const site = latLonFromDegrees(45, 30, { lat: 0, lon: 0, alt: 150 });
const frame = new LocalTangentFrame(site, Wgs84Ellipsoid, "right", 100);
const point = ecefFromLatLonAlt(
  { ...site, alt: 151 },
  Wgs84Ellipsoid,
  new Vector3(),
);
frame.toLocal(point, point); // approximately (0, 100, 0) in centimeters
frame.toEcef(point, point);
latLonAltFromEcef(point, Wgs84Ellipsoid, site); // altitude returns to 151 meters
```

The inverse returns longitude in [−π, π], choosing zero exactly on the polar axis. Near either pole, tiny horizontal errors can cause large longitude changes. Compare reconstructed ECEF positions there. Height is the projection onto geodetic up minus the ellipsoid support distance. No geoid correction applies.

Use finite coordinates and a positive finite scene scale. Inverse conversion rejects points at or inside radius `a * e² / sqrt(1 - e²)` because geodetic normals may intersect in the deep interior. This conservative exclusion also covers some unambiguous points, especially on very flat ellipsoids. Here `a` is the semi-major axis and `e²` the first eccentricity squared. Invalid ellipsoids or failure to converge within 64 iterations raise `RangeError` without modifying the inverse output. Forward functions retain their original unchecked parameter contract.

## Reproduce the evidence

Run `cd packages/math && bun run test` for the [regressions](../packages/math/tests/babylon-math.test.ts), including the southern hemisphere fixture, pole saturation, signed height, a sphere, result reuse, invalid sequences and wraparound.

The comparison requires exact equality for 7,203 positions and normals and 1,536 pairs of offsets. The recording used Node 22 on Linux x64. Trigonometric results may vary in the last bits on other runtimes.

Run `node --test tools/reference/babylon/native.test.mjs` after the workspace build. The [differential tests](../tools/reference/babylon/native.test.mjs) check fourJS against the recording.

Run `node --test tools/reference/babylon/geospatial.test.mjs` for [126 recorded Babylon points](../tools/reference/babylon/geospatial.test.mjs) spanning both poles, the antimeridian, the equator, negative elevations and orbital heights. The test compares both handedness choices to targets constructed using Babylon normals and cross products, with Euclidean error below 10⁻⁷ meters. [Native tests](../packages/math/tests/local-tangent-frame.test.ts) also cover millimeter rebasing, scale, aliasing, singularities, invalid inputs and allocation counts.

## Next comparisons

| Area                                       | Native starting point                                                                                                          | Required before claiming equivalence                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matrix and viewport                        | [Matrix4](../packages/math/src/matrix4.ts), [Frustum](../packages/math/src/frustum.ts)                                         | Compare Babylon right-handed projection and view functions for both depth ranges. Check clip corners, reverse depth, near-plane rejection and matrix multiplication order. |
| Path3D and Curve3                          | [computePathFrames](../packages/math/src/path-frames.ts), [curve interpolations](../packages/math/src/curve-interpolations.ts) | Compare tangent conventions for repeated points, antiparallel edges, seam twist and distance-based interpolation.                                                          |
| SphericalHarmonics and SphericalPolynomial | [SphericalHarmonics3](../packages/math/src/spherical-harmonics3.ts)                                                            | Map coefficient order, signs and basis normalization before comparing directional radiance, irradiance and polynomial reconstruction.                                      |
