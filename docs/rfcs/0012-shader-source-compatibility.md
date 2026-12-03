# RFC 0012: Shader source compatibility — Three GLSL, shader chunks and dynamic node expressions

- **Status:** accepted 2026-12-03 (owner decision delegated to the parity program; recorded as issue [#1405](https://github.com/danielsimonjr/fourJS/issues/1405))
- **Date:** 2026-12-03
- **Owner decision:** accepted 2026-12-03 (issue #1405 directs a per-item decision so no ledger row stays open without one)
- **Spec sections affected:** §57 (materials), §60 (shader system, revision 1.11), §62 (backends), §79–§80 (scene format), §89 (`FourError` codes), §96 (security boundaries), §98 (package architecture)

## Context

Three rows in `docs/R187-MATERIALS.md` were recorded as open or unsupported
without an owner decision:

- "Arbitrary Three GLSL program and shader-chunk compatibility remains open"
  (`ShaderMaterial` / `RawShaderMaterial`).
- "Authored shader modifications remain outside these graphs"
  (`MeshLambertMaterial` / `MeshPhongMaterial`).
- "Dynamic node expressions remain unsupported" (`ShadowNodeMaterial`).

fourJS compiles typed shader graphs rather than arbitrary GLSL: §60 (revision
1.11, RFC 0001 Q1) forbids a source-string material at every tier, the
renderer-side emitters translate a closed IR (§96 keeps serialized graphs safe
data), and the offline transpiler keeps a closed IR with unbounded loops out of
scope (`docs/R187-PARITY-STATUS.md`, `tools/transpile-glsl.mjs`). Full
r187 source compatibility is therefore neither achievable under those sections
nor desirable to approximate silently. This RFC decides each row explicitly so
the boundary is documented, tested, and named in the compatibility tables.

The r187 names involved (`three@0.187.0`) are `glsl`, `glslFn`, `wgsl`,
`wgslFn` (`src/nodes/code/CodeNode.js`, `FunctionNode.js`), the upstream
`ShaderChunk` include route, and `expression()`-style dynamic node expression
strings in node materials and serialized node JSON.

## Proposed decision

1. **Arbitrary Three GLSL program compatibility is a non-goal.** fourJS's
   supported shader surface is a typed shader graph compiled by
   `@fourjs/materials` and emitted as GLSL or WGSL by the two backend
   pipelines (§60, RFC 0001). A `ShaderMaterial`- or `RawShaderMaterial`-
   shaped entry point is not added. The migration path for existing GLSL is
   the **offline transpiler** (`tools/transpile-glsl.mjs`), which compiles a
   bounded, trusted-authoring subset — literals, arithmetic, attributes,
   uniforms, varyings, statically bounded loops with break/continue, helper
   functions with out/inout parameters (issue #1385) — into graph JSON or an
   importable r187 TSL module. Unbounded loops remain outside its supported
   language and are documented as such.
2. **Shader-chunk compatibility is a non-goal.** Upstream chunk text
   (`#include <common>` and every `ShaderChunk` member) is never spliced into
   an emitted program; the emitters generate each program from the closed IR.
   A source string carrying a `#include` or `#version` directive is refused at
   the §96 boundary before it is parsed.
3. **Dynamic node expressions are a non-goal at runtime.** r187's
   `expression()` and the dynamic expression strings a serialized r187 node
   JSON can carry resolve names against r187's open node grammar at build
   time. fourJS's `shaderExpressionNode` compiles the closed arithmetic subset
   instead, and an unresolved reference — any name or call r187's grammar
   would have to resolve — is refused with a stable `FourError` code, never
   approximated. The Three node-material importer
   (`packages/fourjs/src/three-shader-node.ts`) accepts only the defined
   node-record subset and refuses other node types; dynamic expressions in
   scene files stay unsupported.
4. **The four r187 wrappers `glsl`, `glslFn`, `wgsl` and `wgslFn` are
   documented-unverifiable, and no parity credit is claimed for them.** In
   r187 they pass native source text through verbatim: `glsl`/`wgsl` build a
   `CodeNode` whose `code` the backend's encoder splices into the generated
   shader, and `glslFn`/`wgslFn` wrap a `FunctionNode` whose body the backend's
   parser reads. Their behavior is "whatever the active backend's encoder does
   with arbitrary text", which a fourJS graph cannot and must not reproduce —
   §60 forbids a source-string material at every tier. fourJS's same-role
   authoring helpers (`shaderCodeNode`, `shaderFunctionNode`, language
   `"glsl"`/`"wgsl"`) compile the closed arithmetic subset, and that subset has
   dual-backend comparisons (`tests/browser/fixtures/shader-code-nodes-page.mjs`),
   but the r187 names themselves have no fourJS counterpart that accepts raw
   source, so a behavioral comparison backing a credit cannot exist.
5. **The boundary is a guard, not a guess.** `packages/materials/src/shader-code-nodes.ts`
   refuses raw source strings with `FourError` code `UNTRUSTED_INPUT_REJECTED`
   (§89, §96) before the subset compiler runs, with a stable `reason` in
   `error.context`: `shader-chunk-include` (a `#include`/`#version`
   directive), `glsl-program-source` (`void main` entry points, `gl_`
   built-ins), `wgsl-program-source` (entry-point/resource attributes), and
   `dynamic-node-expression` (an unresolved reference in an expression
   snippet). Comment text is stripped before marker detection, so a snippet
   that merely mentions a construct still compiles. A malformed snippet
   _inside_ the subset stays an authoring `RangeError` — that is a typo, not a
   refused category. The boundary is pinned by
   `packages/materials/tests/shader-source-boundary.test.mjs`.

## Alternatives

- **Implement a full GLSL parser and emitter at runtime.** Reopens the closed
  IR that §60 revision 1.11 and §96 pin, drags every §86 payload budget upward,
  and makes determinism (§33) impossible to guarantee across backends — r187
  itself does not attempt it, since each backend parses native text with its
  own encoder.
- **Ship the upstream chunks as data.** The chunks are GLSL and only mean
  something inside r187's program template; a fourJS emitter has no
  corresponding insertion point, and translating every chunk to the IR is a
  maintenance copy of r187's renderer internals with no stable API behind it.
- **Credit `glsl`/`glslFn`/`wgsl`/`wgslFn` anyway.** Static presence of an
  import is not credit, and the wrapper's observable behavior (arbitrary text
  reaching a backend) is exactly what fourJS refuses; a comparison would be
  vacuous.
- **Silently accept the subset and approximate the rest.** Already rejected by
  §60: an unsupported construct is a compile error at the authoring call, never
  a silently dropped value.

## Consequences

- The three `docs/R187-MATERIALS.md` rows move from "open"/"unsupported" to
  recorded non-goals citing this RFC; `docs/COMPATIBILITY.md` gains a shader
  source compatibility subsection; the TODO parity section records the
  decision. No `three/tsl` name is credited and the parity score is unchanged
  (ledger delta 0).
- A host can branch on `FourError.code === "UNTRUSTED_INPUT_REJECTED"` to
  distinguish "we do not compile this category" from "your snippet has a typo".
- Future pressure to relax the boundary (for example a compute-oriented GLSL
  import) amends this RFC rather than reopening the rows silently.
- Issue #1407 (the `.four` binary format) is unaffected: serialized shader
  graphs remain safe data under §96, and this decision adds no new serialized
  category.

## Compatibility analysis

- **Public API:** no new public export. The refusal class of three existing
  entry points (`shaderCodeNode`, `shaderFunctionNode`, `shaderExpressionNode`)
  widens from `RangeError` to `FourError` for the four raw-source categories
  only; every in-subset behavior, message and existing test is unchanged.
  Message text keeps the "unknown value …" wording the expression tests already
  pin.
- **Scene format:** unchanged. Dynamic node expressions were already refused
  by the Three node importer's validation; this decision records that refusal
  rather than changing it.
- **Solver adapters, plugin API:** unaffected. The `SHADER_OPERATORS` plugin
  token (§81) still accepts data-declared operators only, never source text.
- **Compatibility tables:** `docs/COMPATIBILITY.md` section 2 gains a
  hand-written subsection (no generated block changes; no
  `tools/generate-compatibility.mjs` rerun is needed).

## Prototype / benchmark

No benchmark is needed: the decision adds no hot-path work. The evidence is
the boundary test suite (`packages/materials/tests/shader-source-boundary.test.mjs`),
which asserts `error.code`, `error.name` and the structured `context` for each
rejected category, plus a positive control that in-subset snippets still
compile and a negative control that comment text is not refused.
