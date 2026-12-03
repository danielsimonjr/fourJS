---
"@fourjs/render-webgpu": minor
---

Add the WGSL statement emitters that stand in for r187's `nodes/gpgpu` class declarations: `ShaderAtomicFunctionNode` (`atomicAdd`-family calls against a storage or workgroup element, with r187's nine `ATOMIC_*` names and its `(method, pointerNode, valueNode)` order), `ShaderBarrierNode` (`workgroupBarrier` / `storageBarrier` / `textureBarrier`), and `ShaderWorkgroupInfoNode` (`var<workgroup>` buffers with `(scope, bufferType, bufferCount)` and element addresses), plus the `ShaderComputeElement` and `shaderComputeLiteral` helpers. Every emitter refuses an argument the language would reject — including `shared`, a reserved WGSL keyword whose declaration silently reads back zeros.
