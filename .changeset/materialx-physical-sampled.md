---
"fourJS": patch
---

Document and verify image-driven MaterialX roughness and metalness on lit physical surfaces. `instantiateMaterialXSurface` already routes a green-channel roughness and blue-channel metalness graph into a physical surface's factor maps; the new comparison renders `gltf_pbr`, `standard_surface` and `open_pbr_surface` documents on WebGL 2 and WebGPU against r187's own MaterialX loader and against an independent closed-form direct-light calculation, at both source texels, for the sampled factors and for the shaded pixels. No public API changes.
