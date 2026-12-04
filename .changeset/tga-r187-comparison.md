---
"@fourjs/assets": patch
---

Compare the native TGA decoder with the r187 add-on `TGALoader`. The new
`packages/assets/tests/tga-r187.test.mjs` decodes the same bytes with both
readers and compares the image texel for texel on 24- and 32-bit direct
colour in all four stored origins, 8- and 16-bit grey with alpha, 8-bit
palette indices with a non-zero colour-map origin, and raw and repeated RLE
packets (including cross-row packets under a top-origin descriptor), plus the
loader's response path and its declared mipmap filter.
r187 returns top-row-first bytes with `flipY: true`; fourJS stores the bottom
row first, so the comparison mirrors the row and a `flipY: false` read
reproduces r187's byte order. Six r187 decode behaviours are recorded
divergences rather than copied: 16-bit 5-5-5 expansion reaches only 248 and
inverts the attribute bit, a 16-bit palette index becomes a packed colour, a
short payload decodes to black, an out-of-range palette index reads as
opaque black, interleaved storage is read as sequential, and an indexed
colour map must be 24 bits and at most 256 entries; an RLE overrun is
refused on both sides (r187 throws from unguarded `pixel_data.set`) (#1408c,
Part of #1408).
No package behaviour changed.
