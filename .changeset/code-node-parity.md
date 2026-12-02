---
"@fourjs/materials": minor
---

Add the r187 `nodes/code` helpers as an authoring-time snippet compiler:
`shaderCodeNode` / `ShaderCodeNode` (`code`), `shaderExpressionNode`
(`expression`), `shaderFunctionNode` / `ShaderFunctionNode` (`FunctionNode`),
`shaderFunctionCallNode` (`FunctionCallNode`) and `shaderCall` (`call`).

Spec §60 (revision 1.11, RFC 0001 Q1) forbids a source-string material at every
tier, so these helpers read a small closed arithmetic subset — literals,
parameters, locals, `+ - * /`, swizzles, scalar/vector construction, calls and a
final `return` — into graph nodes at authoring time. A backend still compiles
only the `ShaderGraph`, so the compiled program never contains the source text.
`out`/`inout` parameters, control flow, samplers and matrices are refused rather
than approximated.
