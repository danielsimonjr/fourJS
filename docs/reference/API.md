# fourJS Public API Index

<!-- BEGIN GENERATED (api-docs-gen) -->

Package: [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs) · 23 public exports.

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

## Matrices

- [`DepthRange`](exports/math/matrices/DepthRange.md) (type) — `DepthRange` is the string union that selects the clip-space depth to which a projection matrix maps the near and far planes.
- [`Matrix4`](exports/math/matrices/Matrix4.md) (class) — `Matrix4` is a mutable 4x4 matrix, stored in column-major order in a `Float64Array` of 16 elements, that represents affine transforms and camera projections.
- [`WebGLCoordinateSystem`](exports/math/matrices/WebGLCoordinateSystem.md) (const) — `WebGLCoordinateSystem` is the numeric constant 2000 that selects the `"negative-one-to-one"` clip-space depth range in `Matrix4.makePerspective` and `Matrix4.makeOrthographic`.
- [`WebGPUCoordinateSystem`](exports/math/matrices/WebGPUCoordinateSystem.md) (const) — `WebGPUCoordinateSystem` is the numeric constant 2001 that selects the `"zero-to-one"` clip-space depth range in `Matrix4.makePerspective` and `Matrix4.makeOrthographic`.

## Rotations

- [`EulerOrder`](exports/math/rotations/EulerOrder.md) (type) — `EulerOrder` is the string union of the six orders in which three intrinsic Euler rotations about the X, Y and Z axes can be combined.
- [`Quaternion`](exports/math/rotations/Quaternion.md) (class) — `Quaternion` is a mutable quaternion with the fields `x`, `y`, `z` and `w` that represents a 3D rotation when it has unit length.
- [`QuaternionArray`](exports/math/rotations/QuaternionArray.md) (type) — `QuaternionArray` is the type of numeric storage that can be written by index, such as an ordinary array or a typed array, into which `Quaternion` methods write packed components.

## Vectors

- [`Vector3`](exports/math/vectors/Vector3.md) (class) — `Vector3` is a mutable vector with the numeric fields `x`, `y` and `z`, used for positions, directions and scales in a right-handed world in which +Y is up.

<!-- END GENERATED -->
