# Display color and alpha in shader graphs

Use `shaderSrgbToLinear(rgb)` before linear-light shading and `shaderLinearToSrgb(rgb)` when encoding RGB for display. For a change of RGB primaries, `shaderConvertColorSpace(builder, rgba, { source, target, management })` applies the source transfer, the context's linear color matrix and the target transfer in that order. It preserves alpha. Omitting either space selects the working space of the supplied `ColorManagement` context. The default context uses linear sRGB. The graph captures these settings at construction. [Native implementation](../../packages/materials/src/shader-color-space.ts) · [Color contexts](three-color-scalar-functions.md)

`shaderPremultiplyAlpha(builder, rgba)` scales RGB by coverage. `shaderUnpremultiplyAlpha(builder, rgba)` recovers straight RGB and maps zero coverage to transparent black. These expressions can feed another shader operation before the graph writes a pixel. [Shader tests](../../packages/materials/tests/shader-color-space.test.ts)

## Eight r187 display exports

Each row renders six RGBA inputs to a floating-point target on WebGL2 and WebGPU. The fixture reads signed and HDR channels, both transfer cutoffs and alpha values from zero to one. Each of 624 channel readbacks agreed exactly between the engines. An independent calculation checks the same values using the transfer equations and D65 sRGB/Display P3 primary matrices. [Renderer and numerical comparisons](../../tests/browser/fixtures/shader-display-colors-page.mjs)

| r187 export           | fourJS operation                                   | Comparison                                                                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sRGBTransferEOTF`    | `shaderSrgbToLinear`                               | Piecewise decoding of RGB, including signed input and encoded values above one.                                                                                                                                                                        |
| `sRGBTransferOETF`    | `shaderLinearToSrgb`                               | Piecewise encoding of RGB, including values around the linear-light cutoff.                                                                                                                                                                            |
| `convertColorSpace`   | `shaderConvertColorSpace` with both spaces         | sRGB to Display P3 and back, identical labels, an empty input label and disabled color management.                                                                                                                                                     |
| `workingToColorSpace` | Omit `source`                                      | Linear Display P3 working space to sRGB.                                                                                                                                                                                                               |
| `colorSpaceToWorking` | Omit `target`                                      | sRGB to linear Display P3 working space.                                                                                                                                                                                                               |
| `ColorSpaceNode`      | Build a conversion expression with resolved spaces | The fixture constructs the r187 class directly twice. One instance converts Display P3 to linear sRGB. The other resolves the working and renderer output spaces. fourJS takes the output label explicitly. The comparison covers the resulting color. |
| `premultiplyAlpha`    | `shaderPremultiplyAlpha`                           | Fractional alpha scales RGB while preserving alpha.                                                                                                                                                                                                    |
| `unpremultiplyAlpha`  | `shaderUnpremultiplyAlpha`                         | Division by fractional alpha preserves HDR. Nonblack RGB at zero alpha becomes transparent black.                                                                                                                                                      |

## Working-space luminance

Use `shaderWorkingLuminanceCoefficients(builder, management)` to capture the current linear RGB space's three luminance weights. Pass the resulting vector to `shaderLuminance(rgb, weights)` to calculate relative luminance. Both helpers default to linear sRGB when called without a context or weights. Building a new graph after changing the context picks up the new weights.

The comparison writes the coefficients to RGB and luminance to alpha. Six inputs per space cover linear sRGB, linear Display P3 and linear Rec. 2020. Both renderers compare the four channels with r187's `workingLuminanceCoefficients` and `luminance`, and with an independent weighted sum. [Floating-point readbacks](../../tests/browser/fixtures/shader-display-colors-page.mjs)

## Tone mapping in linear light

Use `shaderToneMapRgb(builder, rgb, mode, exposure)` for an RGB expression or `shaderToneMapping(builder, rgba, mode, exposure)` to preserve the incoming alpha. Exposure accepts a scalar constant or shader expression and multiplies the linear-light input. The `"none"` operator bypasses exposure. Apply display encoding separately when your destination requires it.

Surface graphs can omit the RGBA helper's exposure and attach `updateShaderToneMappingExposure` as their material's `frame` draw hook. The hook reads `renderer.toneMappingExposure` at draw time and uses one when the property is unset. Use `shaderToneMappingExposure(builder)` to read that value in another expression. Screen effects can supply the exposure directly through a pass uniform.

| r187 graph exports                                              | fourJS path                                     | Direct comparison                                                                                             |
| --------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `linearToneMapping`, `reinhardToneMapping`, `cineonToneMapping` | RGB modes `"linear"`, `"reinhard"`, `"cineon"`  | Exposed clamp, rational compression and filmic toe/shoulder.                                                  |
| `acesFilmicToneMapping`, `agxToneMapping`, `neutralToneMapping` | RGB modes `"aces-filmic"`, `"agx"`, `"neutral"` | Saturated HDR highlights, chromatic shifts, neutral toe and highlight desaturation.                           |
| `toneMapping`                                                   | RGBA helper with explicit exposure              | Original factory for six curves and bypass, sampled while the renderer has a different exposure.              |
| `ToneMappingNode`                                               | RGBA helper with the live exposure hook         | Original class constructed directly, configured with `setToneMapping` and rendered for six modes plus bypass. |
| `toneMappingExposure`                                           | Renderer exposure uniform                       | A separate RGB swatch tracks changing exposure, including zero and values above one.                          |

The Chromium fixture renders seven signed, dark, neutral and HDR swatches per path to RGBA16F. Each raster backend compares 147 RGBA results with r187. Numerical checks include an independently calculated HDR anchor for each curve, all linear and Reinhard outputs, bypass and exposure. Factory and class comparisons write the original node directly to the r187 material and read all four output channels, including fractional alpha. [Tone-mapping fixture](../../tests/browser/fixtures/shader-tone-mapping-page.mjs)

## Scope within the display family

The r187 `three/tsl` entry point exposes **77 names from 18 display files**. At commit `441c3125`, the named-import scan found 17 of them in tests. The rows below distinguish the values those tests actually compare. The sections above cover eight color and alpha names, two luminance names, eleven blend and grading names and nine tone-mapping names. The inventory's JSON output lists every export by file. [Entry-point inventory and reproduction](../R187-TSL-ENTRYPOINT.md)

| Upstream display files | Export count | Observed scope                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | -----------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BlendModes             |            5 | Each of `blendBurn`, `blendDodge`, `blendScreen`, `blendOverlay` and `blendColor` has an isolated RGBA readback on WebGL2 and WebGPU against r187. [Blend fixture](../../tests/browser/fixtures/shader-mat2-page.ts)                                                                                                                       |
| ColorAdjustment        |            8 | Each of `grayscale`, `saturation`, `vibrance`, `hue`, `posterize` and `cdl` has an isolated RGBA readback; `luminance` and `workingLuminanceCoefficients` are credited separately. [Grading fixture](../../tests/browser/fixtures/shader-mat2-page.ts) · [Formula checks](../../packages/materials/tests/shader-display-reference.test.ts) |

## Blend modes and color adjustment

Each r187 blend and grading helper above is exercised through `shader-mat2-page.ts` with one operation per draw. The probe renders four RGBA texels per pass and compares native WebGL2 and WebGPU output with the matching r187 TSL backend. Package tests evaluate the same operations with independent JavaScript formulas in `shader-display-reference.ts`. Native graph helpers live in `shader-blend.ts` and `shader-color-adjustment.ts`. Working-space luminance remains on the dedicated display-color fixture (#1371).
| ColorSpaceFunctions, ColorSpaceNode, PremultiplyAlphaFunctions | 8 | All eight have the individual comparisons above. |
| ScreenNode | 9 | Coordinates, size and viewport are drawn directly. Screen UV also feeds the safe-UV depth probe. [Screen metrics](../../tests/browser/fixtures/screen-coordinate-page.ts) · [Depth probe](../../tests/browser/fixtures/depth-safe-uv-page.mjs) |
| FrontFacingNode | 5 | A fragment output records `frontFacing` alongside clipping and builtin values. [Clipping fixture](../../tests/browser/fixtures/shader-clip-distances-page.mjs) |
| RenderOutputNode | 2 | `renderOutput` supplies color to a LUT in an inspector grading comparison. [Output fixture](../../tests/browser/fixtures/inspector-grading-page.mjs) |
| BumpMapNode, NormalMapNode | 4 | Material map rendering has separate fixtures. This audit found no direct comparison of these display exports. |
| PassNode, ToonOutlinePassNode | 6 | No direct comparison of these pass constructors or factories was identified. |
| ToneMappingFunctions, ToneMappingNode | 9 | All nine have the individual graph comparisons above. The stock renderer output pass has a separate [HDR comparison](../../tests/browser/fixtures/hdr-output-page.ts). |
| ViewportDepthNode, ViewportDepthTextureNode, ViewportSharedTextureNode, ViewportTextureNode | 21 | Depth and framebuffer operations have separate renderer coverage. This audit found no individual comparison of these exported display operations. |
