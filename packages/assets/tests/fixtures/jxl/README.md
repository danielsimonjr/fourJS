The original files were encoded with FFmpeg's libjxl encoder using lossless
modular compression (`-distance 0 -effort 3`) and packed float32 straight RGBA
input with a linear transfer function. The 2×2 Rec.709 source has top-row pixels
`(4, .25, .5, 1)` and `(.5, 2, 1, .5)`, then bottom-row pixels
`(.125, .5, 2, 1)` and `(1, .75, .375, 1)`. The 2×1 Display P3 source
contains `(2, 0, 0, 1)` and `(0, 1, 0, .25)`.

The two Rec.2020 fixtures store the same neutral grayscale code values, 0.5 and 0.75 on the top row, then 1 and 0.25 on the bottom row, with opaque alpha. FFmpeg tagged them with SMPTE ST 2084 (PQ) and ARIB STD-B67 (HLG), respectively.

## Independent decoder comparison for #1795

Compared the four files here and all 83 JPEG XL files in [hdrify's sample directory at 1c26f195](https://github.com/bhouston/hdrify/tree/1c26f19584021c0e89488879b2dc7b61c56139b1/assets/jxl) against the Debian x86-64 build of libjxl and libjxl_cms 0.11.2. The external samples and their reference files stay outside this repository. The TypeScript target was `decodeJxl` at fourJS revision `49ee242`, before the loader reverses rows and packs half floats.

All 87 first displayed images (245,557 pixels) matched dimensions and alpha exactly. On 86 images the largest RGB difference divided by `max(1, abs(reference))` was below 0.000435. This normalization keeps errors near black in linear-light units and accounts for values above 1 in HDR. The separate spot-color case differed by 0.234375 because libjxl composites the spot channel by default. Disabling that compositing with `JxlDecoderSetRenderSpotcolors(decoder, JXL_FALSE)` produced an exact match. FourJS reads the base color and alpha without applying the ink.

| Sample or group                                          | Maximum absolute RGB difference |
| -------------------------------------------------------- | ------------------------------: |
| Straight linear RGBA, associated alpha, orientations 1–8 |                               0 |
| Lossless RGBA8                                           |                     0.000000239 |
| VarDCT RGBA8                                             |                      0.00000370 |
| 300 × 150 lossless multi-group                           |                     0.000000239 |
| 301 × 151 VarDCT multi-group                             |                      0.00000334 |
| Crafted splines and noise                                |                     0.000000716 |
| Text patches, including grayscale                        |                        0.000435 |
| Linear P3                                                |                        0.000123 |
| Rec.2020 HLG                                             |                        0.000358 |
| Rec.2020 PQ, peak 10,000 nits                            |                         0.00353 |

Values in the table are rounded up. These observations cover first-frame pixels, excluding later animation frames, timing, auxiliary channels and browser Canvas2D behavior.

### Reference procedure

1. Subscribe to `JXL_DEC_BASIC_INFO`, `JXL_DEC_COLOR_ENCODING` and `JXL_DEC_FULL_IMAGE`. Use the default orientation and coalescing, request unpremultiplied alpha, and take the first full image in four-channel `JXL_TYPE_FLOAT` format. Leave tone mapping off.
2. Set the default CMS. For XYB request linear sRGB with `JxlDecoderSetOutputColorProfile`. Six layered samples require blending in their original encoding. For `color/*_layers.jxl` and `features/layered_lossy.jxl`, request the original encoded profile instead.
3. For those six and the images using their original profiles, convert decoded color channels separately with `JxlGetDefaultCms()`, leaving alpha untouched. Use the data ICC profile from `JxlDecoderGetColorAsICCProfile` and the image intensity target. The linear sRGB output ICC was written by `djxl vardct_rgb8.jxl reference.pfm --color_space=RGB_D65_SRG_Rel_Lin --icc_out=linear.icc`. For fixtures with intensity targets of 10,000 (PQ) or 1,000 (HLG) nits, multiply RGB by that target divided by 203. Leave the 255-nit fixtures unchanged.
4. Compare all top-down RGBA samples. The [automated color checks](../../jxl-color-reference.test.ts) record these reference values for the four local files. Their scaled RGB tolerance is 0.0001, allowing for ICC matrix rounding. Alpha must match exactly.

### Rebuilding the original RGBA bars

The test also embeds an original lossless 545 × 3 image spanning three modular groups. Generate `bars.raw` by writing the test's six RGBA byte tuples in row-major order, choosing `colors[(Math.floor(x / 17) + y) % 6]` at each pixel. With FFmpeg 7.1.5 and libjxl 0.11.2:

```sh
ffmpeg -f rawvideo -pix_fmt rgba -s 545x3 -i bars.raw -c:v libjxl -distance 0 -effort 5 -threads 1 bars.jxl
ffmpeg -i bars.jxl -pix_fmt rgba -f rawvideo reference.raw
cmp bars.raw reference.raw
```

The public portable loader test reverses its output rows, converts linear RGB to sRGB and rounds straight alpha directly. All 6,540 bytes must match, including translucent pixels across the 256- and 512-pixel boundaries.
