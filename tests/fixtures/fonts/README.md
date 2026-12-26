# Shaping fixtures

## OFL fonts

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

`noto-sans-cff.otf` and `noto-sans-jp-cid.otf` are subsets with CFF outlines. The first is name-keyed and the second is CID-keyed with five font DICTs. Both are under OFL 1.1 (OFL.txt), with these copyright notices:

- Noto Sans: Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic)
- Noto Sans JP: © 2014-2021 Adobe (http://www.adobe.com/).

| Fixture                | Source                                                                                                                 | Source SHA-256                                                     | Fixture SHA-256                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `noto-sans-cff.otf`    | `test/fonts/noto/NotoSans-Regular.otf` in the npm package harfbuzzjs 0.4.13, font version 2.012                        | `75985b68f425b0f15562588fba7ee631bdf4bca616fc557f20d3aa27429be443` | `72f23d1cebc2b793b249ab1c4e759824e8ea091f7a824759ddd8619a5f865654` |
| `noto-sans-jp-cid.otf` | https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/SubsetOTF/JP/NotoSansJP-Regular.otf, font version 2.004 | `dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073` | `c56e19295c2a0fa13e4c7deb0e54d27af59adf539c405fa39c0e8e977a658dbc` |

Reproduce them with fontTools 4.61.1.

```sh
options="--no-recalc-timestamp --layout-features= --notdef-outline --name-IDs=0,1,2,3,4,5,6,7,8,9,11,13,14"
pyftsubset NotoSans-Regular.otf --text='AÅgß&%8é' $options --output-file=noto-sans-cff.otf
pyftsubset NotoSansJP-Regular.otf --text='Ag8あ漢鬱—。' $options --output-file=noto-sans-jp-cid.otf
```

## DejaVu Sans shaping subset

`dejavu-shaping.ttf` exercises all four RFC 0008 scripts at 2048 units per em.
It comes from [DejaVu Sans 2.37](https://dejavu-fonts.github.io/) in Debian's
fonts-dejavu-core package. See [DejaVu-LICENSE.txt](DejaVu-LICENSE.txt).
The input SHA-256 is `57f73e11f51999432bf7ab22ce55b6f945d5eca1bf824404cfa9ec2e3718c84e`.
The subset SHA-256 is `9a92a5bdeffab346a0eda785bd76759164729c9aa25e0c8501e1b30ecf111dce`.
Reproduce with fontTools 4.61.1 from this directory.

```sh
pyftsubset /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf --text=' AVffiéx́αβЖизньسلامبِسْمِ' --output-file=dejavu-shaping.ttf --no-recalc-timestamp --no-hinting
```
