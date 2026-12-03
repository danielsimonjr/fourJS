---
"fourJS": minor
---

The offline GLSL transpiler (`tools/transpile-glsl.mjs`) lowers helper `out` and
`inout` parameters into writes in the caller's scope: an `out` parameter starts
at zero of its declared type, an `inout` parameter starts at the caller's
current value, `void` helpers carry their results through output parameters,
and early returns keep the values written before them per lane. Declarations
without an initializer read as zero until written. The comparison fixture draws
the r187 GLSL transpiler output for the same snippet and pins its documented
upstream divergence (by-value TSL Fn parameters; WGSL pointer signatures
without pointer call sites).
