# Babylon.js frame graph and effects

[Issue #1765](https://github.com/danielsimonjr/fourJS/issues/1765) compared Babylon.js 9.40.0 with the fourJS [render graph](../packages/render/src/render-graph.ts). The engines share a producer–consumer pattern. Their scheduling, allocation and shader authoring APIs differ.

## Frame capture

The reference capture ran a Babylon WebGL2 `FrameGraphClearTextureTask` followed by `FrameGraphCopyToBackbufferColorTask`. The copy depended on the clear task's output handle. In the live [browser fixture](../tests/browser/fixtures/graph-resolve-page.mjs), the first fourJS scene pass clears a four-sample transient and the second samples its resolved color via `COPY_EFFECT` into an independent RGBA8 target. The [Playwright check](../tests/browser/fixtures/graph-resolve-check.ts) attaches the raw RGBA frame, pass counts, allocation data and capability flags to the result as `graph-frames.json`.

| SwiftShader capture                          | Resolution | Expected and observed at every pixel | Pooled slots | Bytes during draw / after graph disposal / after renderer disposal |
| -------------------------------------------- | ---------- | ------------------------------------ | ------------ | ------------------------------------------------------------------ |
| Babylon WebGL2 9.40.0, one sample (recorded) | 16 × 8     | 32, 96, 180, 255                     | Unmeasured   | Unmeasured                                                         |
| fourJS WebGL2, four samples                  | 16 × 8     | 32, 96, 180, 255                     | 1            | 3584 / 3584 / 0                                                    |
| fourJS WebGPU, four samples                  | 16 × 8     | 32, 96, 180, 255                     | 1            | 3584 / 3584 / 0                                                    |

All 512 bytes must match the known color, which is also the value Babylon returned for every pixel. The native test checks that resolve is visible to the following pass. A uniform clear cannot establish edge coverage, texture orientation or filter-kernel equivalence. A separate experiment requesting four samples in the Babylon WebGL2 task returned transparent black on this host. The cause is unresolved. The capture used one Babylon sample and does not show matching multisample implementations. See also the [triangle coverage fixture](../tests/browser/fixtures/multisample-page.ts).

The byte count is the [attachment budget](../packages/render/src/render-target-bytes.ts), excluding the application-owned output and driver overhead. Each texel costs four samples of four color bytes plus two depth bytes per sample, then four resolved color bytes. The graph returns the slot to the renderer's free list. Renderer disposal destroys the retained target and resets the pool byte count.

## Dependency and failure cases

- FourJS keeps insertion order. Declare an earlier producer in `inputs` to keep its transient alive, and name it in `sourceTransient` to bind its color as the effect source. The placeholder source is ignored. [Validation](../packages/render/tests/transient-targets.test.ts) now ignores that placeholder too, even if it points at the output. Disabling the actual producer gives an `unwritten` warning. Disable consumers too to avoid stale contents.
- The [trace tests](../tools/reference/babylon/graph.test.mjs) separate feedback, late writes and missing writes. In a chain A → B → C, A and C share a physical slot. B must remain separate because each producer overlaps its consumer. The first slot transitions from attachment to texture and back. Three 16 × 8 color-only buffers would cost 1536 bytes. Two slots cost 1024. Resizing to 32 × 8 requires 2048 active bytes. The pool retains 3072 bytes across a return to the original size, with no extra allocation.
- Undeclared reads in custom passes remain opaque. Pin those outputs with `persistent: true`. Validation is a setup check and must be repeated after changing materials or pass state.
- A [recording WebGPU device test](../packages/render-webgpu/tests/webgpu-renderer.test.ts) simulates loss and replacement, checks that the logical graph target survives and requires new texture creation and viewport submission on the replacement device. This exercises the recovery path without forcing physical adapter loss.
- WebGL2 advertises no compute shaders and exposes no dispatch method. The WebGPU browser check requires both. Only dispatch availability is compared here. Use [compute validation](../packages/render-webgpu/tests/compute-validation.test.ts) and [readback](../packages/render-webgpu/tests/compute-readback.test.ts) for backend-specific kernel tests. Babylon compute tasks and resource layouts require explicit porting.

## Effects and node translation

| Babylon operation                               | fourJS starting point                                                                                          | Remaining comparison                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ShadowGenerator filtering                       | [PCF](../tests/browser/shadow-pcf.spec.ts), [variance maps](../packages/render/tests/variance-shadows.test.ts) | Fix light matrices, atlas tile size, compare direction and bias units. Sweep across a receiver edge before matching a PCF quality preset. Variance filtering and contact-hardening PCSS use different algorithms.                                                                                     |
| BloomEffect threshold, kernel, scale and weight | [MultiscaleBloomPass](../packages/render/src/multiscale-bloom.ts)                                              | Extract bright linear pixels, blur and recombine before display encoding. The native [13-draw pyramid test](../packages/render/tests/multiscale-bloom.test.ts) verifies odd dimensions, reuse and release. Compare HDR impulse energy and radial falloff before transferring kernel or weight values. |
| ImageProcessingConfiguration                    | [shaderRenderOutput](../packages/render/src/shader-render-output.ts)                                           | Apply exposure and tone mapping once, then the requested display transfer. Explicitly align alpha premultiplication and Babylon post-process placement. Test dark ramps, HDR values and translucent colors before assigning pixel parity.                                                             |

Babylon NodeRenderGraph describes tasks and resource connections. NodeMaterial describes shader computations. Port task connections to passes and lifetimes first. Separately translate supported material expressions into typed shader nodes with explicit texture bindings, stages and color spaces. Subgraphs containing history buffers, custom code or compute dispatch require manual integration. No serialized Babylon node graph importer or automated shader translator is provided.

## Reproduce

After installing locked dependencies and building the workspace, run the following commands from the repository root. The full Playwright configuration also needs the built examples and Chromium with WebGPU support. The captures above used an isolated fixture server with Chromium SwiftShader and unsafe WebGPU enabled.

```sh
node --test tools/reference/babylon/graph.test.mjs
(cd packages/render && bun run test tests/render-graph.test.ts tests/transient-targets.test.ts tests/multiscale-bloom.test.ts tests/shadow-node.test.ts tests/variance-shadows.test.ts tests/shader-render-output.test.ts tests/shader-tone-mapping.test.ts)
(cd packages/render-webgpu && bun run test tests/webgpu-renderer.test.ts)
bun run examples:build
bun run test:browser graph-resolve.spec.ts
```
