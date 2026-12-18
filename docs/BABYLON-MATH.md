# Babylon.js math parity

This review compares `@babylonjs/core@9.40.0` against `@fourjs/math`, available through the fourJS `/math` subpath. The reference package is only needed to reproduce the differential checks. FourJS uses radians, right-handed Y-up scene space, mutable values and explicit result storage. See [the math package](../packages/math/README.md) and [§7b](SPECIFICATION.md).

## Reviewed operations

| Babylon.js reference                                                                                                     | fourJS entry                                                               | Evidence and limits                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [Halton2DSequence](https://unpkg.com/@babylonjs/core@9.40.0/Maths/halton2DSequence.js)                                   | [Halton2DSequence](../packages/math/src/halton-2d-sequence.ts)             | Constructor exposes centered sample 1. `next()` wraps, `setDimensions()` applies on the next sample and `regenerate()` immediately resets. |
| [Wgs84Ellipsoid and LatLonFromDegreesToRef](https://unpkg.com/@babylonjs/core@9.40.0/Maths/math.geospatial.functions.js) | [Wgs84Ellipsoid and latLonFromDegrees](../packages/math/src/geospatial.ts) | Frozen WGS 84 axes in meters. Degree conversion writes radians and preserves altitude and longitude turns.                                 |
| LatLonToNormalToRef                                                                                                      | latLonToNormal                                                             | Unit geodetic up. Near the poles latitude saturates. At middle latitudes this generally differs from the normalized position vector.       |
| EcefFromLatLonAltToRef                                                                                                   | ecefFromLatLonAlt                                                          | Forward Earth-centered, Earth-fixed coordinates. Accepts custom semi-major axis and squared first eccentricity. Altitude uses axis units.  |

The sequence stores only the current point and parameters. Each step costs logarithmic time in the sample index. FourJS mutators return the sequence for chaining. Invalid counts, bases and dimensions throw `RangeError` before changing state. Parity covers positive safe integer counts, safe integer bases ≥ 2 and positive finite dimensions at the tested sizes. The light mapper already uses a private centered Halton helper with inverted vertical offset in [light-mapper.ts](../packages/render/src/light-mapper.ts). Its accumulation, sign and scheduling remain unchanged.

ECEF has +Z north and +X on the equator at zero longitude. Keep Earth-scale coordinates in double precision, subtract a local origin and choose an explicit axis mapping before uploading floats. At zero latitude and longitude, for example, a right-handed scene with +X east, +Y up and −Z north maps the ECEF difference to `(dy, dx, -dz)`. Other locations require their own tangent frame. The helpers do no scene mutation, inverse conversion, geoid correction or input validation of ellipsoid parameters.

## Reproduce the evidence

Run `cd packages/math && bun run test` for the [regressions](../packages/math/tests/babylon-math.test.ts), including the southern hemisphere fixture, pole saturation, signed height, a sphere, result reuse, invalid sequences and wraparound.

The same-runtime comparison yielded exact same-runtime equality for 7,203 positions and normals and 1,536 pairs of offsets. Trigonometric results may vary across engines.

Run `node --test tools/babylon-native.test.mjs` after the workspace build. The [differential tests](../tools/babylon-native.test.mjs) use the pinned development dependency.

## Next comparisons

| Area                                       | Native starting point                                                                                                          | Required before claiming equivalence                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matrix and viewport                        | [Matrix4](../packages/math/src/matrix4.ts), [Frustum](../packages/math/src/frustum.ts)                                         | Compare Babylon right-handed projection and view functions for both depth ranges. Check clip corners, reverse depth, near-plane rejection and matrix multiplication order. |
| Path3D and Curve3                          | [computePathFrames](../packages/math/src/path-frames.ts), [curve interpolations](../packages/math/src/curve-interpolations.ts) | Compare tangent conventions for repeated points, antiparallel edges, seam twist and distance-based interpolation.                                                          |
| SphericalHarmonics and SphericalPolynomial | [SphericalHarmonics3](../packages/math/src/spherical-harmonics3.ts)                                                            | Map coefficient order, signs and basis normalization before comparing directional radiance, irradiance and polynomial reconstruction.                                      |
| Geospatial rendering                       | [Forward ECEF](../packages/math/src/geospatial.ts)                                                                             | Verify local east, north and up at equator, poles and antimeridian, scene-unit scaling and precision after camera-relative rebasing.                                       |
