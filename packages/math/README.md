# @fourjs/math

Math primitives. Part of [fourJS](../../README.md).

Implements §7 and the §7b math conventions of [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 1 (§104). Mutable types, radians everywhere, right-handed Y-up.

On the §7b out-parameter policy, as shipped: instance methods mutate in place and return `this`, and `clone()` is the only allocation on a type. Where a result is _not_ `this` the caller owns the storage and the `out` parameter is **required** — `Quaternion.rotateVector3`, `Matrix4.decompose`, and every color conversion. `parseColor` / `parseColorRGB` are the only `out?` on the surface, because parsing a string is setup-time work. This package ships no static factories.

## What's here

- **Vectors** — `Vector2`, `Vector3`, `Vector4`.
- **`Quaternion`** — with shortest-arc slerp (decision D8).
- **Matrices** — `Matrix2`, `Matrix3` and `Matrix4`, including depth-range-parameterized projections (`DepthRange`).
- **`Rectangle2`** — an axis-aligned 2D rectangle (`isEmpty`, `containsPoint`, `equalsApprox`).
- **`Frustum` (§87)** — the six clip planes of a view-projection matrix, with `setFromViewProjection` (both `DepthRange` conventions) and a conservative `intersectsSphere`. The one culling primitive; the world bounds it tests come from `@fourjs/render`.
- **Color (§60a)** — the shared tuple types `ColorRGB` / `ColorRGBA` used by materials, animation, and particles, the sRGB transfer functions (`srgbToLinear`, `linearToSrgb`, and their `RGB` / `RGBA` in-place forms), and `parseColor` / `parseColorRGB`. Every conversion takes a required `out` tuple, is aliasing-safe, and allocates nothing; nothing clamps (odd extension, so out-of-gamut values survive).
- `hsvToRGB(hsv, out)` and `rgbToHSV(rgb, out)` convert normalized RGB channels and HSV in place. Hue uses turns. Apply the sRGB transfer functions separately when changing color spaces.
- **`Ray`** queries boxes, spheres, planes, triangles, points and segments with caller-owned output vectors. Affine transforms preserve the direction magnitude. The parameter returned by `distanceToPlane` is a Euclidean distance when the direction is unit length. Surface intersections return the exit point when starting inside a sphere or box. Picking uses `rayBoxParameter` to report zero for a box already occupied by the origin.
- **`Euler`** converts intrinsic rotation angles to and from native quaternions and rotation matrices in all six axis orders. `reorder(order)` preserves orientation and discards whole revolutions. Use `setQuaternionFromProperEuler(out, first, middle, last, order)` for repeated-axis rotations such as ZXZ. All three angles are in radians.

- **`Capsule`** sweeps a sphere along a finite segment. It tests exact contact against boxes and other capsules, tests point containment and returns tight axis-aligned bounds.
- **`OBB`** stores oriented bounds with an orthonormal basis. It tests points, boxes, spheres, planes and rays, and returns the enclosing `Box3` for broad-phase queries. Affine transforms that shear the source box produce a conservative oriented enclosure.
- **Allocation counter** — `constructionCount` / `resetConstructionCount`, the test hook that keeps hot paths allocation-free. `noteConstruction` is internal: the constructors call it, and it is deliberately **not** exported from the barrel, so a consumer cannot move the gauge.

## Determinism (§33)

Measured from a consumer seat against the shipped tarballs, dogfood cycle 10: the same trace run in Node 24.19.0 and in Chrome 153.0.8010.48 (real browser, Playwright, `channel: "chrome"`), values compared as raw IEEE-754 bit patterns.

- **Bit-identical across the two runtimes** (38,336 bytes of trace, FNV-1a `8ae80b30` on both): `normalize`, `length`, `cross`, `add`, `scale`, `Matrix4.determinant` / `invert` / `fromArray` / `setOrthographic`, `Quaternion.normalize` / `rotateVector3`, `Frustum.setFromViewProjection` / `intersectsSphere`. These paths use `+ - * /` and `Math.sqrt` only, and `Math.sqrt` is correctly rounded by IEEE-754.
- **Not bit-identical across the two runtimes** (34,258 bytes, `e653d62a` on Node against `a3b63ba9` in Chrome): `Quaternion.setFromAxisAngle` (`Math.sin`/`Math.cos`), `Quaternion.slerp` (`Math.acos`/`Math.sin`), `Matrix4.setPerspective` (`Math.tan`). ECMA-262 does not specify the results of those functions, so two engines may legally disagree.

So this package is `same-runtime` in §33's terms, and the three operations above are precisely what stops it being `same-platform`. Both traces repeated byte-for-byte within each runtime. `srgbToLinear` / `linearToSrgb` (`Math.pow`) and `Quaternion.setFromLookDirection` agreed on these two engines, but `Math.pow` is unspecified too — treat that agreement as an observation, not a guarantee.

## Notes

- `Transform` (position/rotation/scale with the dirty channel) lives in `@fourjs/scene`, not here.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/math`; publishes as `@danielsimonjr/fourjs-math`.

`SphericalHarmonics3` stores the first three bands of an RGB radiance field. Evaluate radiance with `getAt` and diffuse hemispherical irradiance with `getIrradianceAt` using a unit direction or normal and a caller-owned result.

`convertRgbColor(rgb, from, to, out)` converts authored sRGB, Display P3 and
linear Rec. 2020 colors. Use `"linear"` as the destination for native material
colors. Negative and HDR components are preserved. `rgbLuminance(rgb, space)`
returns relative luminance in the source gamut.

## Procedural noise

Use `improvedNoise(x, y, z)` for a repeatable Perlin field with a 256-unit lattice period. A `SimplexNoise` instance samples planes, volumes, and time-varying volumes through `sample2`, `sample3`, and `sample4`. Pass a seeded random function to its constructor to choose a different reproducible field.

`boxIntersectsTriangle(box, triangle)` tests inclusive overlap of a finite axis-aligned box and a triangle. Boundary contacts count, including a triangle that collapses to a point or a segment.

Use `new ScalarColorMap("cooltowarm", 64).setRange(min, max)` to assign colors to scalar measurements. `sample(value, rgb)` fills a linear RGB tuple. `legend()` returns a one-pixel-wide RGBA8 strip with the highest value first.

`hslToRGB(hsl, out)` and `rgbToHSL(rgb, out)` use turns for hue and normalized saturation and lightness. Both support in-place conversion. CSS HSL strings accept degree, gradian, radian and turn angles.

`Box3.setFromBufferAttribute` scans decoded positions, including interleaved readers. Use `getBoundingSphere(target)` to enclose its corners. An empty box writes an empty sphere. `Triangle.setFromAttributeAndIndices` and `setFromPointsAndIndices` retain the supplied winding. `Triangle.getInterpolatedAttribute` writes barycentrically blended components into a 2D, 3D or 4D vector.

`ColorManagement` provides a scoped authoring working space with sRGB, Display P3, linear Rec. 2020 and extended-sRGB output metadata. Custom spaces supply chromaticities, transfer, row-major XYZ matrices and luminance coefficients. For example, call `new ColorManagement("display-p3-linear")`, use `colorSpaceToWorking(rgba, "srgb")` while authoring, and call `workingToColorSpace(rgba, "linear")` before assigning a native material or light color. These operations preserve alpha. The manager uses r187's transfer convention for negative RGB, while the existing scalar helpers retain their signed, odd-extended transfer. Output configuration describes the requested display encoding; the renderer continues to use linear sRGB lighting.

`convertRgbaPixels(context, source, from, to, output)` converts a packed straight-alpha RGBA image using the color spaces registered on a `ColorManagement` context. Byte buffers store normalized channels. Float buffers preserve extended RGB. Alpha passes through the color transform. Supply an output of equal component count, including the source itself for in-place conversion.

The [r187 math function ledger](../../docs/guides/three-math-functions.md) maps public vector, rotation, matrix and spatial-query operations to their native equivalents and links each family's tests.

[Three.js r187 color and scalar function equivalents](../../docs/guides/three-color-scalar-functions.md) covers RGB interchange, scoped color management and reproducible random streams.

Use `quadraticBezier(t, start, control, end)`, `cubicBezier(t, start, control1, control2, end)` and `catmullRom(t, before, start, end, after)` to sample individual scalar channels. All three accept parameters outside [0, 1] for extrapolation.

`ScalarColorMap.registerPalette(name, stops)` makes a named palette available to
all tables. `setPalette(name, intervals)` rebuilds a table while retaining its
range. Unknown names select rainbow, and the interval count defaults to 32.
`copy(source)` captures the current table and range. Later palette and range
edits on either instance are independent. The r187 `Lut.copy` implementation
shares its mutable lookup array.

`legend()` contains both endpoints in `intervals + 1` rows.
`writeCanvasLegend()` produces the one-pixel-wide strip used by r187
`Lut.createCanvas()` in exactly `intervals` rows. Its first sample is one step
below the maximum. To repaint an existing canvas, pass the data from
`ctx.getImageData(0, 0, 1, map.intervals)` and write the same image back with
`ctx.putImageData(image, 0, 0)`. As in r187, rounding in the descending step
can leave the last row intact for some interval counts. A fresh strip starts
zero-filled, and each written row is opaque.

## Sampling and geodetic coordinates

`new Halton2DSequence(count, 2, 3, width, height)` exposes the first centered offset through `x` and `y`. Call `next()` once per subsequent sample. `setDimensions(width, height)` takes effect on advancement.

Use `latLonFromDegrees(lat, lon, out)` to populate radian coordinates. Supply `alt` in meters when calling `ecefFromLatLonAlt(site, Wgs84Ellipsoid, out)`. Both positions and `latLonToNormal(site, out)` use Earth-fixed +Z north axes. See [Babylon.js math parity](../../docs/BABYLON-MATH.md) for the scene mapping and tested limits.

Use `latLonAltFromEcef(point, ellipsoid, out)` to recover radians and ellipsoidal height. A `LocalTangentFrame(site, ellipsoid, handedness, scale)` maps Earth-fixed positions to local scene coordinates with `toLocal(point, out)` and back with `toEcef(point, out)`. The default uses WGS 84, right-handed east/up/south axes and one scene unit per meter.
