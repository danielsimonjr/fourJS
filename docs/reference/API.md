# fourJS Public API Index

<!-- BEGIN GENERATED (api-docs-gen) -->

Package: [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs) · 49 public exports.

## Install

```sh
npm install @danielsimonjr/fourjs
bun add @danielsimonjr/fourjs
```

This reference documents `@danielsimonjr/fourjs` 0.3.1 (from package.json).

## Color

- [`ColorHSL`](exports/math/color/ColorHSL.md) (type) — `ColorHSL` is a mutable three-element tuple that holds a hue in turns, and a saturation and a lightness in 0 to 1.
- [`ColorManagement`](exports/math/color/ColorManagement.md) (class) — `ColorManagement` is a self-contained registry of named RGB color spaces that converts colors in place between those spaces, and that keeps one linear working space.
- [`ColorRGB`](exports/math/color/ColorRGB.md) (type) — `ColorRGB` is a mutable three-element tuple that holds straight (non-premultiplied) red, green and blue components, each nominally in 0 to 1.
- [`ColorRGBA`](exports/math/color/ColorRGBA.md) (type) — `ColorRGBA` is a mutable four-element tuple that holds straight (non-premultiplied) red, green, blue and alpha components, each nominally in 0 to 1.
- [`ColorSpace`](exports/math/color/ColorSpace.md) (type) — `ColorSpace` is the string union that states how the values of a resource, such as a texture or a render target, are encoded: `"srgb"` or `"linear"`.
- [`hslToRGB`](exports/math/color/hslToRGB.md) (function) — `hslToRGB([h, s, l], out)` converts a hue in turns, a saturation and a lightness to red, green and blue components, writes them to `out`, and returns `out`.
- [`linearToSrgb`](exports/math/color/linearToSrgb.md) (function) — `linearToSrgb(component)` encodes one linear-light color component as sRGB with the IEC 61966-2-1 piecewise transfer function; it is the inverse of `srgbToLinear`.
- [`linearToSrgbRGB`](exports/math/color/linearToSrgbRGB.md) (function) — `linearToSrgbRGB(source, out)` encodes the linear-light color `source` as sRGB, writes the result to `out`, and returns `out`.
- [`linearToSrgbRGBA`](exports/math/color/linearToSrgbRGBA.md) (function) — `linearToSrgbRGBA(source, out)` encodes the linear-light color `source` as sRGB, writes the result to `out`, and returns `out`; the alpha is copied without change.
- [`parseColor`](exports/math/color/parseColor.md) (function) — `parseColor(css, out)` parses a CSS color string into sRGB-encoded red, green, blue and alpha components, writes them to `out` (or to a new tuple), and returns that tuple.
- [`parseColorRGB`](exports/math/color/parseColorRGB.md) (function) — `parseColorRGB(css, out)` parses a CSS color string into three sRGB-encoded components, discards any alpha, writes the result to `out` (or to a new tuple), and returns that tuple.
- [`rgbToHSL`](exports/math/color/rgbToHSL.md) (function) — `rgbToHSL([r, g, b], out)` converts red, green and blue components in 0 to 1 to a hue in turns, a saturation and a lightness, writes them to `out`, and returns `out`.
- [`srgbToLinear`](exports/math/color/srgbToLinear.md) (function) — `srgbToLinear(component)` decodes one sRGB-encoded color component to linear-light with the IEC 61966-2-1 piecewise transfer function.
- [`srgbToLinearRGB`](exports/math/color/srgbToLinearRGB.md) (function) — `srgbToLinearRGB(source, out)` decodes the sRGB-encoded color `source` as linear-light, writes the result to `out`, and returns `out`.
- [`srgbToLinearRGBA`](exports/math/color/srgbToLinearRGBA.md) (function) — `srgbToLinearRGBA(source, out)` decodes the sRGB-encoded color `source` as linear-light, writes the result to `out`, and returns `out`; the alpha is copied without change.

## Coordinates

- [`Cylindrical`](exports/math/coordinates/Cylindrical.md) (class) — `Cylindrical` is a mutable set of cylindrical coordinates about the Y axis: a distance `radius` from the axis, an azimuth `theta` in radians and a height `y`.
- [`Spherical`](exports/math/coordinates/Spherical.md) (class) — `Spherical` is a mutable set of spherical coordinates: a distance `radius` from the origin, a polar angle `phi` from +Y and an azimuth `theta` about the Y axis, both in radians.

## Geometry

- [`Box2`](exports/math/geometry/Box2.md) (class) — `Box2` is a mutable 2D axis-aligned box, given by its lower corner `min` and its upper corner `max`. The edges are part of the box.
- [`Box3`](exports/math/geometry/Box3.md) (class) — `Box3` is a mutable 3D axis-aligned box, given by its lower corner `min` and its upper corner `max`. The faces are part of the box.
- [`boxIntersectsTriangle`](exports/math/geometry/boxIntersectsTriangle.md) (function) — `boxIntersectsTriangle(box, triangle)` returns true when a filled triangle has at least one point in common with an axis-aligned box.
- [`Capsule`](exports/math/geometry/Capsule.md) (class) — `Capsule` is a mutable solid that contains every point within `radius` of the segment from `start` to `end`. The surface is part of the capsule.
- [`capsuleTriangleContact`](exports/math/geometry/capsuleTriangleContact.md) (function) — `capsuleTriangleContact(capsule, triangle, out)` finds the contact between a capsule and a filled triangle. It writes the contact to `out` and returns `out`, or returns `null` when they do not touch.
- [`CapsuleTriangleContact`](exports/math/geometry/CapsuleTriangleContact-class-2.md) (class) — `CapsuleTriangleContact` is the output object of `capsuleTriangleContact`. It holds a pair of closest points, the direction between them and the contact depth.
- [`Frustum`](exports/math/geometry/Frustum.md) (class) — `Frustum` holds the six clip planes of a view-projection matrix and tests points, spheres and axis-aligned boxes against them.
- [`Line3`](exports/math/geometry/Line3.md) (class) — `Line3` is a mutable 3D line segment from `start` to `end`.
- [`OBB`](exports/math/geometry/OBB.md) (class) — `OBB` is a mutable oriented box, given by its center, its half-size along each local axis and a rotation matrix. The surface is part of the box.
- [`Plane`](exports/math/geometry/Plane.md) (class) — `Plane` is a mutable oriented plane that contains every point `p` with `normal · p + constant = 0`.
- [`Ray`](exports/math/geometry/Ray.md) (class) — `Ray` is a mutable half-line that starts at `origin` and contains the points `origin + t * direction` for `t` of 0 or more.
- [`rayBoxParameter`](exports/math/geometry/rayBoxParameter.md) (function) — `rayBoxParameter(origin, direction, min, max, surface?)` returns the parameter `t` at which the ray `origin + t * direction` first meets an axis-aligned box, or -1 when it misses.
- [`rayTriangleParameter`](exports/math/geometry/rayTriangleParameter.md) (function) — `rayTriangleParameter(origin, direction, a, b, c, side?, barycentric?)` returns the parameter `t` at which the ray `origin + t * direction` meets the triangle, or -1 when it misses.
- [`Rectangle2`](exports/math/geometry/Rectangle2.md) (class) — `Rectangle2` is a mutable axis-aligned rectangle with a corner at `x` and `y` and a size of `width` by `height`.
- [`Sphere`](exports/math/geometry/Sphere.md) (class) — `Sphere` is a mutable sphere with a `center` and a `radius`. The surface is part of the sphere, and a negative radius means an empty sphere.
- [`Triangle`](exports/math/geometry/Triangle.md) (class) — `Triangle` is a mutable 3D triangle with the vertices `a`, `b` and `c`. It calculates areas, normals, barycentric coordinates and closest points.

## Matrices

- [`DepthRange`](exports/math/matrices/DepthRange.md) (type) — `DepthRange` is the string union that selects the clip-space depth to which a projection matrix maps the near and far planes.
- [`Matrix2`](exports/math/matrices/Matrix2.md) (class) — `Matrix2` is a mutable 2x2 matrix, stored in column-major order in a `Float64Array` of 4 elements.
- [`Matrix3`](exports/math/matrices/Matrix3.md) (class) — `Matrix3` is a mutable 3x3 matrix, stored in column-major order in a `Float64Array` of 9 elements, that represents linear 3D maps, normal matrices and homogeneous 2D transforms.
- [`Matrix4`](exports/math/matrices/Matrix4.md) (class) — `Matrix4` is a mutable 4x4 matrix, stored in column-major order in a `Float64Array` of 16 elements, that represents affine transforms and camera projections.
- [`WebGLCoordinateSystem`](exports/math/matrices/WebGLCoordinateSystem.md) (const) — `WebGLCoordinateSystem` is the numeric constant 2000 that selects the `"negative-one-to-one"` clip-space depth range in `Matrix4.makePerspective` and `Matrix4.makeOrthographic`.
- [`WebGPUCoordinateSystem`](exports/math/matrices/WebGPUCoordinateSystem.md) (const) — `WebGPUCoordinateSystem` is the numeric constant 2001 that selects the `"zero-to-one"` clip-space depth range in `Matrix4.makePerspective` and `Matrix4.makeOrthographic`.
- [`writeNormalMatrixOrIdentity`](exports/math/matrices/writeNormalMatrixOrIdentity.md) (function) — `writeNormalMatrixOrIdentity(model, target, offset?, columnStride?)` writes the normal matrix of `model` to the typed array `target`, or writes the identity when `model` is `null` or singular.

## Rotations

- [`Euler`](exports/math/rotations/Euler.md) (class) — `Euler` is a mutable set of three intrinsic rotation angles, `x`, `y` and `z`, in radians, with the axis order in which they apply.
- [`EulerOrder`](exports/math/rotations/EulerOrder.md) (type) — `EulerOrder` is the string union of the six orders in which three intrinsic Euler rotations about the X, Y and Z axes can be combined.
- [`ProperEulerOrder`](exports/math/rotations/ProperEulerOrder.md) (type) — `ProperEulerOrder` is the string union of the six intrinsic rotation sequences whose first and last axes are the same.
- [`Quaternion`](exports/math/rotations/Quaternion.md) (class) — `Quaternion` is a mutable quaternion with the fields `x`, `y`, `z` and `w` that represents a 3D rotation when it has unit length.
- [`QuaternionArray`](exports/math/rotations/QuaternionArray.md) (type) — `QuaternionArray` is the type of numeric storage that can be written by index, such as an ordinary array or a typed array, into which `Quaternion` methods write packed components.
- [`setQuaternionFromProperEuler`](exports/math/rotations/setQuaternionFromProperEuler.md) (function) — `setQuaternionFromProperEuler(out, first, middle, last, order)` writes to `out` the rotation through three intrinsic angles whose first and last axes are the same, and returns `out`.

## Vectors

- [`Vector2`](exports/math/vectors/Vector2.md) (class) — `Vector2` is a mutable vector with the numeric fields `x` and `y`, used for 2D positions, directions, sizes and texture coordinates.
- [`Vector3`](exports/math/vectors/Vector3.md) (class) — `Vector3` is a mutable vector with the numeric fields `x`, `y` and `z`, used for positions, directions and scales in a right-handed world in which +Y is up.
- [`Vector4`](exports/math/vectors/Vector4.md) (class) — `Vector4` is a mutable vector with the numeric fields `x`, `y`, `z` and `w`, used for homogeneous coordinates, plane equations, RGBA channels and axis-angle rotations.

<!-- END GENERATED -->
