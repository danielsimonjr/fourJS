# @fourjs/math

## 0.4.0

### Minor Changes

- ed2da1b: Add working RGB arithmetic, HSL editing and interpolation, matrix transforms and vertex color interchange to the compatibility `Color` class. The native `CSS_COLOR_NAMES` export and `Color.NAMES` share one immutable CSS lookup.
- ed2da1b: Support the six compatibility add-ons for capsules, oriented boxes, surface sampling, HSV conversion, extended RGB spaces and scalar color tables. Expose independent snapshots of palette stops.

## 0.3.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.

## 0.3.0

### Minor Changes

- 6014979: Convert Earth-fixed positions to geodetic coordinates and local tangent frames. Reject tiled ground buffers above 64 MiB before allocation. Reassigning the same animation mask now leaves playback unchanged. Use syncWithMask after editing a mask in place.
- 86bf817: Add forward geodetic conversions, cyclic Halton sampling, independently textured ground tiles and reusable animation target masks.

## 0.2.0

### Minor Changes

- d628bfb: Convert packed byte and floating-point RGBA images between registered color spaces while preserving straight alpha.
- 599e76b: Add native swept-sphere capsules with box and capsule intersection tests and tight axis-aligned bounds.
- 6a08ac1: Add working-space RGB packing and CSS formatting, HSL interpolation and offsets, and caller-owned Mulberry32 streams and sampled UUIDs.
- 479d9d7: Expose scalar uniform Catmull–Rom, quadratic Bézier and cubic Bézier interpolation.
- b3d89fb: Capture independent cube mip levels in RGBA8 or half-float and apply the cube camera's layer mask to every face.

  Build off-center perspective projections directly in the native clip-depth convention with Matrix4.setPerspectiveFrustum.

- c5e1617: Write normal transforms directly into draw and instance buffers on both native GPU backends.
- 1ef493e: Extract intrinsic Euler angles from rotation matrices or quaternions and reorder orientations across all six axis sequences.
- dd116bc: Extract axis-angle rotations from matrices and retain the rotation axis for tiny quaternion angles.
- 37d1f40: Add pooled multi-camera frustum queries for native renderables, sprites and world-space bounds, and plane assignment and copying for individual frusta.
- e74b6aa: Sample improved Perlin noise and two-, three- and four-dimensional simplex gradient noise.
- 5c1448a: Convert normalized RGB and HSL tuples in place and parse CSS hue angles in gradians, radians and turns.
- 3afed0c: Convert normalized RGB and HSV colors in place.
- 9dcff91: Convert a light's correlated color temperature in Kelvin to linear RGB.
- be2a517: Support signed reflected decomposition, Euler iteration and offset writes, quaternion JSON, dimension-preserving triangle interpolation, and camera projection/unprojection. The Three Object JSON reader reuses the signed decomposition.
- 01a2e8d: Add a mutable column-major Matrix2 with identity, row assignment and array loading.
- 6d30c13: Query oriented bounds against points, spheres, planes, rays and other boxes. Picking can refine a candidate's axis-aligned envelope with a local-space oriented box.
- 6f0d953: Sweep polygon profiles and holes along arc-length curves using transported frames shared with motion and ObjectLoader.
- 17021ae: Convert all six proper Euler rotation sequences to a quaternion using caller-owned storage.
- 0890d0d: Expose normalized integer component scales for typed storage.
- eb72dc6: Support reversed zero-to-one camera projections for picking, culling, frustum guides, wide lines, planar reflections, and CPU Gaussian projection.
- 385daef: Reconfigure and copy scalar color maps, register named palettes, and write reusable r187-compatible RGBA canvas legends.
- 61c27a4: Map scalar measurements to scientific palettes or custom color stops and generate matching legends.
- 1e91092: Add scoped RGB color management with selectable working primaries, custom color-space definitions, linear conversion matrices and extended-sRGB output metadata.
- 7c990a9: Sample uniform directions, rotations, and vector components from caller-supplied random streams.
- e4ab01d: Evaluate, blend and serialize three-band spherical harmonics for RGB radiance and diffuse irradiance.
- 90707ed: Read packed and normalized vertex attributes directly in box bounds and indexed triangle queries. Add box bounding spheres and handle unbounded axes in plane intersection tests.
- 06e077a: Round-trip boxes, planes and bounding spheres through JSON. Infinite box endpoints retain their signs when saved to text.
- 9283d64: Query capsule contacts against triangles and transformed static meshes. The triangle hierarchy returns the deepest contact, closest points, normal and source triangle index.
- 92f5f68: Test triangle overlap against axis-aligned bounds, including boundary contacts and degenerate line or point triangles.
- 60e5886: Use the same watertight ray-triangle test for scene picking, static triangle queries and math intersections. Return optional barycentric weights from rayTriangleParameter.
- 397b378: Convert Display P3, sRGB and linear Rec. 2020 authoring colors and measure their relative luminance.

### Patch Changes

- f6f1f5e: Add camera-facing textured sprites with anchored screen rotation, perspective scaling, and matching CPU and GPU picking.
- f65fdf3: Keep pending fixed steps through pause, compute stable angles for extreme finite vectors, and sequence adjacent tween channels across nested timelines.
- f26e64e: Reduce the bundled size of Matrix4 multiplication while preserving in-place products and change notifications.
- 6a0e899: Apply the homogeneous divide to box corners when transforming bounds with perspective matrices.
- 05f7b17: Match Three.js r187 fractional animation frame timing and Bézier handles, read PLY files with carriage-return line endings, and preserve compatible rotation, vector and Matrix3 subclasses when cloning.
- 92cbd2d: Add the r187 constants audit: `docs/R187-CONSTANTS.md` maps all 211 `export const`
  bindings of r187 `src/constants.js` to a fourJS constant, a fourJS string-union member or
  a documented no-equivalent reason, and `packages/math/tests/r187-constants.test.ts` reads
  the pinned `three@0.187.0` source at test time, failing on a missing row, a changed value,
  a stale row or a new r187 export.
- 60f4610: Reduce shared renderer code by sharing draw-order comparisons, render list assembly and transform math.
- 1809980: Reduce bundle size by reusing the matrix setters when resetting a matrix to identity.
- e9cd124: Use watertight ray–triangle intersections so roundoff at shared edges does not leave gaps between neighboring faces.

## 0.1.0

### Minor Changes

- Initial public release, published as part of fourJS 0.1.0.
