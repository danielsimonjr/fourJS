# MaterialX shader functions in Three.js r187

The published `three/tsl` module exports 49 names beginning with `mx_`.
Native shader graphs cover all 49 in the domains below. Each comparison checks
GPU results against r187 and an independent numeric expectation. For 47 names,
both native renderers run against r187 on the same backend. For the two wide
fractal outputs, both native renderers run against r187 WebGPU. The file loader
has its own typed node definitions and defaults.

| Direct comparison         | Named exports (omit the common `mx_` prefix)                                                                                                                                                                                                                                                                                                                                         | Native behavior                                                                                                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arithmetic (7)            | `add`, `subtract`, `multiply`, `divide`, `modulo`, `power`, `invert`                                                                                                                                                                                                                                                                                                                 | Graph arithmetic supports broadcast inputs. Addition and subtraction default to zero, division, multiplication, floor modulo and power to one. Invert is amount minus input, with default amount one. Tests use finite divisors and nonnegative power bases.   |
| Color conversion (2)      | `hsvtorgb`, `rgbtohsv`                                                                                                                                                                                                                                                                                                                                                               | Native vec3 conversions cover hue wrapping, gray, signed and HDR inputs.                                                                                                                                                                                       |
| Rotation (2)              | `rotate2d`, `rotate3d`                                                                                                                                                                                                                                                                                                                                                               | `rotateMaterialXVector` accepts clockwise degrees. 3D uses the normalized authored axis, defaulting to +Y. The tested domain uses nonzero axes.                                                                                                                |
| Coordinates and ramps (8) | `aastep`, `ramplr`, `ramptb`, `ramp4`, `splitlr`, `splittb`, `transform_uv`, `place2d`                                                                                                                                                                                                                                                                                               | Clamped ramps and bilinear corners, derivative-filtered splits, scale/offset UVs and both placement orders match an independent 8×8 pixel calculation.                                                                                                         |
| Numeric and selection (8) | `atan2`, `safepower`, `contrast`, `smoothstep`, `ifgreater`, `ifgreatereq`, `ifequal`, `separate`                                                                                                                                                                                                                                                                                    | Atan2 preserves argument order. Safe power and contrast use the first input lane. Smoothstep uses a step for reversed or equal edges. Scalar conditions select a whole value and vector conditions select per lane. Named and numbered outputs route channels. |
| Time and conversion (4)   | `timer`, `frame`, `heighttonormal`, `srgb_texture_to_lin_rec709`                                                                                                                                                                                                                                                                                                                     | The frame index follows a renderer’s update cycle. Time is measured in seconds. Height derivatives produce a tangent-space normal; color conversion applies the sRGB transfer curve to RGB.                                                                    |
| Procedural noise (18)     | `noise_float`, `noise_vec3`, `noise_vec4`, `cell_noise_float`, `cell_noise_vec3`, `fractal_noise_float`, `fractal_noise_float_2d`, `fractal_noise_vec2`, `fractal_noise_vec3`, `fractal_noise_vec4`, `unifiednoise2d`, `unifiednoise3d`, `worley_noise_float`, `worley_noise_float_2d`, `worley_noise_float_3d`, `worley_noise_vec2`, `worley_noise_vec3`, `worley_noise_vec3_style` | Gradient, cell, fractal and Worley fields support planar and volume coordinates. Unified noise selects among these four fields and remaps their output.                                                                                                        |

The rotation fixture checks live inputs against the upstream TSL functions and an
independent quaternion calculation. File tests decode constant rotations, signed
modulo and color inversion through actual r187 MaterialX documents. An image
graph checks per-fragment arithmetic on two UV sets.
[Direct shader comparisons](../../tests/browser/fixtures/materialx-hsv-page.mjs) ·
[File comparisons](../../tests/browser/fixtures/materialx-vector-swatches.ts) ·
[Sampled image comparison](../../tests/browser/fixtures/materialx-sampled-swatch.ts)

For an authored `surface_unlit`, `createMaterialXUnlitGraph(surface, resolveImage?)`
builds an unlit graph directly. Procedural ramps default to UV0. Place2d file
nodes can feed ramp coordinates or a sampled image; the reference fixture uses
a placed secondary UV set. [Ramps, placement and file comparisons](../../tests/browser/fixtures/materialx-ramps-page.mjs)

## Sampled roughness and metalness on a physical surface

`instantiateMaterialXSurface` routes a sampled arithmetic graph into a physical
surface's factor maps when the graph is exactly what glTF's metallic-roughness
workflow needs: a green channel multiplied by a scalar constant for roughness and
a blue channel multiplied by a scalar constant for metalness. The two channels may
come from one image or from two, on either UV set. `gltf_pbr`,
`standard_surface` and `open_pbr_surface` each name those inputs differently
(`roughness`/`metallic`, `specular_roughness`/`metalness` and
`specular_roughness`/`base_metalness`), and all three route the same way.

Because the sampled values become material factors rather than a colour, they are
only visible through the lighting model: roughness moves the specular lobe and
metalness moves the diffuse/specular split. The comparison therefore renders a lit
quad under one directional light and reads both the sampled factors and the shaded
pixels. Three documents share one pair of graphs — one pair of scales, the same
pair exchanged, and a zero-metalness dielectric — and each is checked at both
source texels, so a graph that read the wrong channel, the wrong texel or the
texture's average cannot match. The lit value is also computed independently from
the closed-form direct-light model, so a shared defect in both renderers would
still fail. [Physical sampled comparison](../../tests/browser/fixtures/materialx-physical-sampled-page.mjs) ·
[Independent lit calculation](../../tests/browser/fixtures/materialx-physical-sampled-expected.mjs)

A graph that samples any other combination is refused with a `RangeError` rather
than silently shaded as a constant: an added or mixed term, a different channel, or
a per-fragment transform of the sampled value has no factor-map equivalent. Such a
surface needs an unlit material, or a graph built by hand.

A MaterialX `time` input reads the renderer’s authored `renderTime` in seconds.
A `frame` input reads its one-based animation frame. Renders inside the same
`withShaderFrame` share the ordinal. An independent render advances it.
`materialXHeightToNormal` encodes a height gradient relative to the supplied UVs.
It accepts signed scales and gives a flat encoded normal for degenerate gradients.
In a linear Rec. 709 document, a filename input marked `colorspace="srgb_texture"`
decodes into linear RGB. A resolved GPU texture already marked sRGB supplies
that conversion during sampling. [Clock, height and transfer comparisons](../../tests/browser/fixtures/materialx-time-conversion-page.mjs)

The numeric fixture compares 51 direct shader outputs with r187 and independent calculations. Two 8×8 unlit files check the same operators through the loader, including a scalar exponent on a color input, channel selection and the omitted boolean equality operands. [Numeric graphs and files](../../tests/browser/fixtures/materialx-numeric-cases.mjs)

Use `materialXPerlin`, `materialXCell`, `materialXFractal`,
`materialXWorley` and `materialXUnifiedNoise` when authoring shader graphs.
They default to UV coordinates. A three-component position selects a volume even
when its depth is zero. A fractal accumulates up to 32 octaves. Worley supports
Euclidean, squared Euclidean, Manhattan and Chebyshev distances, along with the
winning cell value or color. [Shader authoring](../../packages/materials/README.md#materialx-procedural-noise)

The procedural fixtures check 64 gradient, cell, fractal and unified samples and
86 Worley samples on each backend. Eight additional RGB and RGBA fractal
samples compare the two native renderers with r187 WebGPU at zero, one, three
and four octaves. The original r187 WebGL2 shader for the wide-field comparison
crashes the SwiftShader compiler in the test environment.
[Gradient, cell, fractal and unified comparisons](../../tests/browser/fixtures/materialx-noise-check.ts) ·
[Worley comparisons](../../tests/browser/fixtures/materialx-worley-check.ts)
