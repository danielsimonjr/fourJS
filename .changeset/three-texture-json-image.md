---
"fourJS": patch
---

Complete the r187 `Texture.toJSON` record in `writeThreeTexture`: `image` now carries the source UUID and a document call serialises the source into `meta.images` — a data-texture pixel table, or six oriented face records for a cube — once per shared source, with a UUID that stays with the source object across documents. `userData` is written from a binding option when non-empty and omitted when empty, as r187 does. Formats or layouts neither reader restores with the same texels (integer formats, float32, no CPU texels, authored cube mips) are refused and documented. Compared field by field against real r187 output, with one written document reloaded through r187 `ObjectLoader` and the fourJS reader showing matching decoded pixels.
