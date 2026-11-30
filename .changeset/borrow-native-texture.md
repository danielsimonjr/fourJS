---
"@fourjs/render": minor
"@fourjs/render-webgl": minor
"@fourjs/render-webgpu": minor
"@fourjs/materials": patch
---

Sample application-owned 2D textures using `importWebglTexture` or `importWebgpuTexture`. The wrapper checks its originating context or device and leaves allocation, pixel updates, and destruction to the caller.
