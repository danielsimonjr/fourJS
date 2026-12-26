---
"@fourjs/render-webgpu": patch
---

WebGPU releases cached node attribute and storage copies after a full unused render, including scenes that no longer draw node materials. Setting an instance count to zero keeps published attribute values intact when drawing resumes. Disposal during a draw defers release until the next render so earlier commands can still be submitted.
