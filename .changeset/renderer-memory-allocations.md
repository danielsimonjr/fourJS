---
"fourJS": minor
"@fourjs/render": minor
"@fourjs/render-webgl": minor
"@fourjs/render-webgpu": minor
---

Inspect retained geometry, sampled texture and render-target counts for one WebGL2 or WebGPU renderer. MemoryInspector displays allocated target color bytes, including multisampling and the resolve image. Preparing a disposed texture now releases its stale upload on either backend.
