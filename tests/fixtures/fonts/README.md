# OFL shaping fixtures

Retrieved 2026-09-11 from the official Noto distribution. License: OFL 1.1 (OFL.txt).
NotoSans version 2.008; NotoSansArabic version 2.009. SHA-256 pins exact font revisions.

- Source: https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf
- SHA-256: `b85c38ecea8a7cfb39c24e395a4007474fa5a4fc864f6ee33309eb4948d232d5`
- Source: https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansArabic/NotoSansArabic-Regular.ttf
- SHA-256: `ceea25b464a656dc3b26849bab9356740401af62aedf1bfa8b7f0d9b75925b1b`

Separate Arabic font is required: NotoSans has no Arabic coverage. No font rasterizer or font loader is introduced.

`cubic-test.otf` is an original two-glyph OpenType/CFF test font. The C glyph contains a cubic arch with endpoints at (0, 0) and (600, 0) and control points at (0, 700) and (600, 700), in a 1000-unit em.

`noto-geometry.ttf` contains the glyphs used in the r187 outline and extrusion comparisons, subset from the pinned `NotoSans-Regular.ttf` above. The space, question mark, B, O and composite é keep their original outlines and advances. The font-wide bounding box is preserved for multiline layout. The two winding modes compare runtime output from both font loaders.

Reproduce the fixture with fontTools 4.61.1 from this directory.

```sh
pyftsubset NotoSans-Regular.ttf --text='B O?é' --output-file=noto-geometry.ttf --no-recalc-bounds --no-recalc-timestamp --layout-features=''
```

SHA-256 is `3bc41c85200cd11912937d6bdb042d68a4c4d38db17963e5f743a06f20bfceed`.
