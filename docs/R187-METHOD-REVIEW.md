# Three.js r187 method review

The counts below were recorded while the tests called `three@0.187.0` directly, last at [53d5c7b](https://github.com/danielsimonjr/fourJS/commit/53d5c7b42cff978994f8d763bad9331b85f93bf0). The package is no longer installed, and the linked tests check recorded r187 results.

## Results on 2026-12-15

The original 4,508 entries now divide into four groups. The first three groups give 4,337 methods with test calls. Including the original 501, the scan accounts for calls to 4,838 of 5,009 methods. This is an execution inventory. It cannot measure feature completeness.

| Evidence for an originally unlocated method | Methods |
| ------------------------------------------- | ------: |
| Direct call or constructor expression       |   1,398 |
| Generated call by name                      |   2,305 |
| Observed during a larger comparison         |     634 |
| No recorded call                            |     171 |

Of the 171 remaining entries, 84 belong to nodes and 87 to renderers. They include 49 empty backend hooks and 28 abstract or empty node methods. The other 94 include builder internals, unsupported assignments, shader source handling, per-attachment blending and clears, independent pass scissoring, WebGL storage fallbacks, and XR layers. Filter the JSON rows by `state === "remaining"` for individual reasons. The parity check verifies the fixture references and rejects missing or obsolete reasons.

### What the comparisons establish

- The [browser scene](../tests/browser/fixtures/compat-scene-page.mjs) checks loop replacement and cancellation, live render target textures before and after resize, and sRGB canvas pixels. The [backend probe](../tests/browser/fixtures/r187-backend-page.mjs) compares uniform buffer limits and rendered pixels after r187 compiles asynchronously. The native graph compiler still runs synchronously.
- The [compute lifecycle](../packages/render-webgpu/tests/r187-compute-phase.test.mjs) and [storage tests](../packages/render-webgpu/tests/r187-compute-storage.test.mjs) check dispatch and binding descriptions on recording devices. The [structured storage fixture](../packages/fourjs/tests/r187-node-struct-storage.test.mjs) checks flat typed records. It does not cover nested records or establish hardware performance.
- [Texture offsets](../packages/fourjs/tests/r187-texture-offset.test.mjs) expose an r187 difference. Three.js constructs an offset for a 3D storage read but drops it on the path to the final shader. The native implementation applies the offset. [Browser probes](../tests/browser/fixtures/storage-image-page.mjs) check the sampled texels.

## Import coverage

After a workspace build, run the following to see which named imports a migrating application can resolve. The upstream names come from the [recorded r187 surface](../tools/docs/r187-surface.json). The JSON includes the complete missing-name list and type differences for the three package entry points. The [migration guide](guides/three-compatibility.md) explains how to install the exact aliases and how to interpret the results.

```sh
node tools/docs/three-compat-surface.mjs
node tools/docs/three-compat-surface.mjs --json > compatibility-exports.json
```

Every route is counted separately. The same constructor can appear on two paths. A matching name and JavaScript type do not establish constructor options, shader semantics or device behavior.

## Changes since the 501-method baseline

At [7ea7f88](https://github.com/danielsimonjr/fourJS/commit/7ea7f88784ed89a4f2ab61c8c907b0aba5cfcee0), the direct call scan found 501 of 5,009 class methods. Run the following in a clone with full Git history to inspect the other 4,508 methods at the last comparison revision. No upstream package is needed.

```sh
node tools/docs/three-method-sites.mjs --review
node tools/docs/three-method-sites.mjs --review --json > method-review.json
```

Each row identifies the original declaring class, method and source file. The [baseline](../tools/docs/r187-method-baseline.json) records the original calls and a digest of the full set of method names. The parity guard checks every baseline identity against the [recorded calls](../tools/docs/r187-method-calls.json) and fails if a cited test file is missing.

- **Direct** means the scanner recognized at least one call. Follow the file and line to inspect what the test asserts. Setup and cleanup calls also appear.
- **Dynamic** means a listed test exercises the method by name. The [swizzle test](../packages/materials/tests/r187-swizzle-methods.test.mjs) enumerates all 2,040 generated `set` and `flip` methods on r187's Node prototype. It compares the emitted lanes with evaluated native graphs for a four-component input. It also checks narrower inputs separately. This covers the tested graph operations, without claiming a driver compiled every expression.
- **Indirect** means a fixture intercepted a call on the original r187 prototype during a larger comparison. The fixture verifies that the call occurred. Its assertions concern the whole operation. The method may have untested argument combinations and side effects.
- **Remaining** means no test call was identified. The JSON rows include reasons where available, including abstract dispatch hooks, backend-specific work and concrete features still missing.

Each method counts once. A direct call takes priority over a generated call, which takes priority over an indirect observation. The [fixture index](../tools/docs/r187-method-fixtures.json) lists the generated and indirect calls at the comparison revision. Its keys combine the declaring class and a space-separated list of method names. Constructor-valued properties on keyframe tracks and PropertyBinding are invoked with `new`. The separate [public export inventory](R187-PUBLIC-EXPORTS.md) counts names across entry points.
