---
"fourJS": patch
---

Write r187 `Texture.toJSON`'s sampler and format fields from a native texture with `writeThreeTexture`: mapping, channel, repeat/offset/center/rotation, the `wrap` pair, format, the explicit `internalFormat: null`, type, normalized, colorSpace, both filters, anisotropy, flipY, generateMipmaps, mipmapsAutoUpdate, premultiplyAlpha and unpackAlignment, plus the UUID cache a document call shares. Compared field by field against r187. The image source UUID and userData are a later change. Scene backdrops and environments now emit the same record shape.
