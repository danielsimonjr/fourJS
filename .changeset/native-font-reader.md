---
"@fourjs/text": minor
"fourJS": minor
---

Read TrueType and OpenType fonts in TypeScript. `fourJS/text/opentype` no longer depends on opentype.js. Damaged glyphs, endless composites and endless subroutines are refused with `UNTRUSTED_INPUT_REJECTED`. Characters that a font maps to glyph 0 now count as missing, so `fontChain` can supply them. Fallback fonts in `createOpenTypeMsdfAtlas` are scaled by their own units per em. Atlases build about four times as fast, and `createOpenTypeMsdfAtlas` throws a `RangeError` for outlines that need too much work.
