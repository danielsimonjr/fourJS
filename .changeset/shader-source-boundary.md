---
"@fourjs/materials": patch
---

The r187 shader source-string entry points (`shaderCodeNode`, `shaderFunctionNode`,
`shaderExpressionNode`) now refuse raw shader source at the §96 boundary with
`FourError` code `UNTRUSTED_INPUT_REJECTED` and a stable `reason` in
`error.context`: a `#include`/`#version` directive (`shader-chunk-include`),
raw GLSL program text such as a `void main` entry point or a `gl_` built-in
(`glsl-program-source`), raw WGSL program attributes (`wgsl-program-source`),
and an unresolved reference in an expression snippet
(`dynamic-node-expression`). RFC 0012 records the decision: arbitrary Three
GLSL program compatibility, shader chunks and dynamic node expressions are
non-goals, and the r187 `glsl`/`glslFn`/`wgsl`/`wgslFn` wrappers are
documented-unverifiable with no parity credit. Comment text is stripped before
marker detection, and malformed snippets inside the documented subset stay
authoring `RangeError`s.
