---
"@fourjs/materials": minor
---

Add the r187 `js(src, includes)` helper as `shaderJs` / `ShaderJsNode`, the
host-only member of the `nodes/code` family: a `js` code node never compiles as
a WebGL or WebGPU fragment, so the helper parses one closed arithmetic subset of
the JavaScript source — decimal literals, parameters, unary `+`/`-`,
`+ - * /`, parentheses, and calls to the named declarations its includes carry —
and evaluates it on the CPU. Control flow, assignment, member access and every
other JavaScript construct are refused rather than approximated; no source text
is ever handed to `eval`, `Function` or a backend.
