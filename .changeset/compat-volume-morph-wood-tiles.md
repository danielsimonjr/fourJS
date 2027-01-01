---
"fourJS": minor
---

Add 10 native-backed Three.js r187 compatibility add-on routes for volumetric slicing (`Volume`, `VolumeSlice`), morph animation (`MorphAnimMesh`, `MorphBlendMesh`), creased tile normals (`TileCreasedNormalsPlugin`), procedural wood and LDraw materials (`WoodNodeMaterial`, `LDrawConditionalLineMaterial`, `LDrawConditionalLineNodeMaterial`), and texture decompression (`WebGLTextureUtils`, `WebGPUTextureUtils`).

`WoodNodeMaterial` draws its grain, uses the r187 clearcoat of each finish and changes its grain with `setGrain()`. `MorphAnimMesh` and `MorphBlendMesh` write the weights that the renderer reads, and `MorphAnimMesh.playAnimation()` throws an error for an unknown name.
