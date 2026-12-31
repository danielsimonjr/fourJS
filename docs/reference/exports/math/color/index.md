[fourJS Reference](../../index.md) / Color

# Color

<!-- BEGIN GENERATED (api-docs-gen) -->

15 public exports in category **Color**.

| Export | Kind | Description |
| --- | --- | --- |
| [`ColorHSL`](ColorHSL.md) | type | `ColorHSL` is a mutable three-element tuple that holds a hue in turns, and a saturation and a lightness in 0 to 1. |
| [`ColorManagement`](ColorManagement.md) | class | `ColorManagement` is a self-contained registry of named RGB color spaces that converts colors in place between those spaces, and that keeps  |
| [`ColorRGB`](ColorRGB.md) | type | `ColorRGB` is a mutable three-element tuple that holds straight (non-premultiplied) red, green and blue components, each nominally in 0 to 1 |
| [`ColorRGBA`](ColorRGBA.md) | type | `ColorRGBA` is a mutable four-element tuple that holds straight (non-premultiplied) red, green, blue and alpha components, each nominally in |
| [`ColorSpace`](ColorSpace.md) | type | `ColorSpace` is the string union that states how the values of a resource, such as a texture or a render target, are encoded: `"srgb"` or `" |
| [`hslToRGB`](hslToRGB.md) | function | `hslToRGB([h, s, l], out)` converts a hue in turns, a saturation and a lightness to red, green and blue components, writes them to `out`, an |
| [`linearToSrgb`](linearToSrgb.md) | function | `linearToSrgb(component)` encodes one linear-light color component as sRGB with the IEC 61966-2-1 piecewise transfer function; it is the inv |
| [`linearToSrgbRGB`](linearToSrgbRGB.md) | function | `linearToSrgbRGB(source, out)` encodes the linear-light color `source` as sRGB, writes the result to `out`, and returns `out`. |
| [`linearToSrgbRGBA`](linearToSrgbRGBA.md) | function | `linearToSrgbRGBA(source, out)` encodes the linear-light color `source` as sRGB, writes the result to `out`, and returns `out`; the alpha is |
| [`parseColor`](parseColor.md) | function | `parseColor(css, out)` parses a CSS color string into sRGB-encoded red, green, blue and alpha components, writes them to `out` (or to a new  |
| [`parseColorRGB`](parseColorRGB.md) | function | `parseColorRGB(css, out)` parses a CSS color string into three sRGB-encoded components, discards any alpha, writes the result to `out` (or t |
| [`rgbToHSL`](rgbToHSL.md) | function | `rgbToHSL([r, g, b], out)` converts red, green and blue components in 0 to 1 to a hue in turns, a saturation and a lightness, writes them to |
| [`srgbToLinear`](srgbToLinear.md) | function | `srgbToLinear(component)` decodes one sRGB-encoded color component to linear-light with the IEC 61966-2-1 piecewise transfer function. |
| [`srgbToLinearRGB`](srgbToLinearRGB.md) | function | `srgbToLinearRGB(source, out)` decodes the sRGB-encoded color `source` as linear-light, writes the result to `out`, and returns `out`. |
| [`srgbToLinearRGBA`](srgbToLinearRGBA.md) | function | `srgbToLinearRGBA(source, out)` decodes the sRGB-encoded color `source` as linear-light, writes the result to `out`, and returns `out`; the  |

<!-- END GENERATED -->
