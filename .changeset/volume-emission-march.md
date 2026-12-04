---
"@fourjs/render": minor
---

Add an emission–absorption march to the scalar volume pass: `mode: "emission"` marches the camera-to-exit ray in an authored `steps` count (1–887) with a per-channel `scattering` tint multiplying the sampled field into both the per-step attenuation and the emission, accumulated back to front exactly as r187's volumetric lighting model does. `steps` and `scattering` are refused outside emission mode, `steps` must be an integer in range, and emission marching requires a uniformly scaled similarity `matrixWorld` (general affine is a recorded follow-up). The WebGL2 and WebGPU scalar-volume shaders now pack eleven uniform `vec4`s (the step count, the voxel world scale and the camera position in voxel space join the existing block).
