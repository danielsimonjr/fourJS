---
"@fourjs/render-webgpu": minor
---

Add the WGSL dispatch emitters that complete the r187 `nodes/gpgpu` class family: `ShaderComputeBuiltinNode` (the five exported builtins with the `@builtin(...)` parameter spellings and component accesses the r187 WGSL builder declares), `ShaderComputeNode` (verbatim `workgroupSize` storage — no padding, that belongs to `computeKernel` — plus the `@compute @workgroup_size(...)` header and the dispatch grid the r187 WebGPU backend derives from a numeric count), and `ShaderSubgroupFunctionNode` (r187's 25 subgroup method constants with the `enable subgroups;` directive). Every emitter refuses an input the language would reject.
