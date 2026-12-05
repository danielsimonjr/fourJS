---
"@fourjs/text": minor
---

Add `createOpenTypeMsdfAtlas`: a bounded TrueType/OpenType-CFF decoder that rasterizes requested glyphs into the multi-channel signed-distance atlas `SdfTextMaterial`'s `"rgb"` path draws, so applications pass font bytes instead of a prepared distance field. Malformed or oversized font bytes are refused with `FourError` `UNTRUSTED_INPUT_REJECTED` (§96); `parseOpenTypeTypeface` now runs the same bounded decode, and `openTypeGlyphOutline` exposes one character's raw outline commands.
