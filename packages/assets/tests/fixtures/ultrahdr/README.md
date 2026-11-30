# Ultra HDR reference

The two-by-two patch pattern was generated for this test. The 32 × 16 source supplied linear HDR RGB and 8-bit sRGB intents, in top-to-bottom order.

| Patch        | HDR                 | SDR           |
| ------------ | ------------------- | ------------- |
| Top left     | 4, 2, 1             | 230, 177, 128 |
| Top right    | 1.5, 0.4, 0.1       | 213, 117, 62  |
| Bottom left  | 0.3, 0.14, 0.08     | 146, 103, 80  |
| Bottom right | 0.025, 0.025, 0.025 | 44, 44, 44    |

Google libultrahdr v1.4.0 (d52a0d13814ca399fc8a07e23de1d2c63f0e8404), compiled with both UHDR_WRITE_XMP and UHDR_WRITE_ISO, encoded `patches.jpg`. The encoder arguments were `-m 0 -p radiance.raw -y base.raw -w 32 -h 16 -a 4 -b 3 -c 0 -C 0 -t 0 -s 2 -M 0 -q 100 -Q 100`. The reference linear RGBA16F values in the tests were read from its decoder output using `-m 1 -j patches.jpg -o 0 -O 4`. The raw RGBA files contain the component JPEGs independently decoded with Pillow. The browser tests decode the actual JPEGs and upload the result to each GPU backend.

The Display P3 fixture repeats the same input and commands with encoder flags `-c 1 -C 1`. Its gain JPEG decodes identically. The P3 test converts the independently reconstructed primary RGB values through the Display P3 to linear sRGB matrix.

The reverse-direction fixture `reverse-pq.jpg` contains independent quality-100 component JPEGs generated with Pillow. Base codes are 192, 160, 128 and 64. Gain codes are 255, 128, 64 and 0. Its RGB ICC profile uses BT.709 primaries and CICP transfer 16 (PQ). The ISO and Adobe descriptors specify 3 stops of HDR base headroom, 0 alternate stops, 0–3 stops of gain, gamma 1, base offset 1/32 and alternate offset 1/64. Reference pixels come from `avifRGBImageApplyGainMap` in libavif 1.2.1 at display ratios 1, 2, 4 and 8, decoding its binary16 PQ output with the ST 2084 EOTF at 203-nit diffuse white. The HLG case changes only the ICC transfer byte to 18 and uses the same reference function.
