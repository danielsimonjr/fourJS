The Helvetiker Regular typeface is the Three.js r187 example font. The JSON includes the original MAGENTA copyright and font license. [Upstream font](https://github.com/mrdoob/three.js/blob/r187/examples/fonts/helvetiker_regular.typeface.json)

Unicode 15.1.0 `DerivedBidiClass.txt`, `GraphemeBreakProperty.txt`,
`emoji-data.txt` and `GraphemeBreakTest.txt` are UCD fixtures.
`tools/generate-bidi-classes.mjs` and `tools/generate-nsm-code-point.mjs`
(via `bidi-classes.ts`) regenerate bidi/NSM tables byte-for-byte after Prettier.
Grapheme clustering at runtime uses `Intl.Segmenter`;
`GraphemeBreakTest-15.1.0.txt` is the official conformance file run against
that Segmenter (ICU version recorded when a line differs).
