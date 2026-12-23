---
"@fourjs/assets": minor
"@fourjs/render": minor
"@fourjs/render-webgl": patch
"@fourjs/render-webgpu": patch
"@fourjs/render-canvas": patch
"@fourjs/render-svg": patch
"@fourjs/materials": patch
"@fourjs/animation": patch
"@fourjs/physics": patch
"@fourjs/physics-rapier": patch
"@fourjs/physics-box2d": patch
"@fourjs/physics-physjs": patch
"@fourjs/physics-soft": patch
"@fourjs/diagnostics": minor
"@fourjs/input": patch
"fourJS": minor
---

Security review fixes for content that an application loads.

- glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
- The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
- A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
- An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
- Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
- Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.
