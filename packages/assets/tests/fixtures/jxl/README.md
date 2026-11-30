The original files were encoded with FFmpeg's libjxl encoder using lossless
modular compression (`-distance 0 -effort 3`) and packed float32 straight RGBA
input with a linear transfer function. The 2×2 Rec.709 source has top-row pixels
`(4, .25, .5, 1)` and `(.5, 2, 1, .5)`, then bottom-row pixels
`(.125, .5, 2, 1)` and `(1, .75, .375, 1)`. The 2×1 Display P3 source
contains `(2, 0, 0, 1)` and `(0, 1, 0, .25)`.

The two Rec.2020 fixtures store the same neutral grayscale code values, 0.5 and 0.75 on the top row, then 1 and 0.25 on the bottom row, with opaque alpha. FFmpeg tagged them with SMPTE ST 2084 (PQ) and ARIB STD-B67 (HLG), respectively.
