# RFC 0013 — Opt-in Three.js r187 imports

- **Status** Accepted
- **Date** 2026-12-15
- **Owner decision** The owner approved the opt-in compatibility layer on 2026-12-15.
- **Spec sections affected** §60 shader system, §62 renderer capabilities, §§79–80 serialization, §90 compatibility and §98 package architecture. No specification amendment.

## Context

Applications migrating from Three.js often keep live references to positions, materials, samplers and camera controls. An importer can reconstruct a snapshot, but the application also needs its later edits to affect rendering. The native scene and material types have different constructors and ownership rules.

## Proposed decision

Ship explicit compatibility entry points under the existing umbrella package. Provide exact aliases for supported r187 module specifiers. Applications opt in through their resolver. Each adapter retains the native object, forwards edits or synchronizes it at a documented operation such as a draw, and preserves resource sharing in the supported scene format.

Keep Three.js as a pinned test dependency. Defer numeric TSL operations to the existing typed graph. [RFC 0012](0012-shader-source-compatibility.md) continues to govern shader source input. Keep the renderer and physics package boundaries intact.

## Alternatives

A global remap would change the behavior of unrelated dependencies, including unsupported add-ons. A runtime fallback to Three.js would introduce a second renderer and make it possible to mix incompatible object graphs by accident. Extending every native class with migration-specific overloads would increase bundle sizes for native applications and leave constructor conflicts unresolved.

## Consequences

Applications can reuse supported imports and type-check against the actual adapters. The migration surface requires its own contract tests. A native behavior comparison alone cannot establish import compatibility. New adapters need a supported route, type declarations and tests for the behavior they expose.

## Compatibility analysis

This adds umbrella subpaths under the public API row in [the compatibility table](../COMPATIBILITY.md). Existing native imports, scene schema, solver declarations and plugin APIs are unchanged. The Three.js JSON subset is a separate import and export format. A matching name does not promise arbitrary subclasses, extensions or data records. See [the migration guide](../guides/three-compatibility.md).

## Prototype and verification

The [unchanged JavaScript scene](../../packages/fourjs/tests/fixtures/migrating-scene.mjs) runs with stock r187 and again under the exact aliases. A [strict TypeScript consumer](../../tests/fixtures/compat-client.mts) compiles against both sets of declarations. [Browser tests](../../tests/browser/webgpu/mrt.spec.ts) compare animated canvas colors. The existing application size budgets continue to apply.
