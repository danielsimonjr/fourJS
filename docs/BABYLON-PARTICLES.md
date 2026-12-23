# Babylon.js particle comparison

[Issue #1766](https://github.com/danielsimonjr/fourJS/issues/1766) compares [Babylon.js 9.40.0](https://github.com/BabylonJS/Babylon.js/tree/9.40.0/packages/dev/core/src/Particles) with [fourJS particles](../packages/particles/README.md). The Babylon values are recorded, and no Babylon package is installed. The shared reference is a point emitter at the origin. Four particles move at two units per second along +Y with a one-second lifetime. Each update advances by 0.125 seconds with no acceleration.

## What transfers

| Behavior               | Babylon.js                                                             | fourJS and measured scope                                                                                                                                                                                |
| ---------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Point emission         | `createPointEmitter`, both directions +Y, fixed power and manual count | `ParticleEmitter.emit(4)`, zero spread, fixed `initialSpeed`. CPU positions and ages match at every live step.                                                                                           |
| Spherical distribution | `SphereParticleEmitter(1, 0, 0)` samples a unit shell                  | `spreadAngle: Math.PI` samples launch directions from a point. Angular elevation matches after mapping the random draws. Spawn positions differ.                                                         |
| Size and color         | `addSizeGradient` and `addColorGradient`                               | Size 1 → 3 → 2 with the middle stop at half-life. Straight RGBA red → transparent blue. CPU values match for all four particles at each live step. Randomized gradient ranges remain outside this check. |
| Sprite cells           | Inclusive IDs 2–5 with change speed 2 and looping                      | [particleSpriteCell](../packages/particles/src/sprite-cell.ts) returns 2, 3, 4, 5 twice per lifetime. Use it with a custom atlas renderer. The built-in billboard still samples the full texture.        |
| Expiration             | CPU count falls from four to zero on update eight                      | Both native modes age and compact on the CPU. The fixed-rate CPU fixture agrees at the boundary. GPU slot counts in Babylon follow a different rule, described below.                                    |

The [Node fixtures](../tools/reference/babylon/particles.test.mjs) compare fourJS with values recorded from Babylon's NullEngine and `animate(true)` at a deterministic timestep. The initial Babylon update spawns particles, equivalent to immediate native emission. For the angular comparison, seed 17 supplies 4,096 sets of lifetime, speed, azimuth and polar draws. Babylon received the complementary polar draw first and then azimuth. All native velocities stay within 1e−6 of unit length. Their Y components agree within 1e−6 and all eight equal-width Y bins match. This checks a shared distribution, without assuming identical RNG consumption, azimuth bases or volume sampling.

For one-shot sprite playback, set `loop: false`. The helper holds the last valid cell at completion. Babylon's CPU formula can return one beyond the end when the normalized traversal reaches one. Random cell offsets and GPU atlas UV selection remain unverified.

## GPU execution, fallback and restart

- The same [Node fixtures](../tools/reference/babylon/particles.test.mjs) hold all four positions read from Babylon's WebGL2 transform feedback buffers on Chromium SwiftShader. The positions match native CPU output from spawn through update six. On update seven Babylon returned all four particles to the origin and advanced them again on update eight. The active count stayed at four. Reset returned it to zero and a second run gave the same trace. An active GPU slot count cannot substitute for a CPU live count.
- Native WebGPU simulation uses [WgpuParticleSimulation](../packages/render-webgpu/src/wgpu-particle-simulation.ts). CPU code owns births, lifetimes, appearance and swap-removal. The device owns integrated positions and velocities. The [WebGPU tests](../tests/browser/webgpu/webgpu-gpu-particles.spec.ts) exercise compute-to-draw residency, CPU field-stack agreement and scene-depth collision. The [billboard test](../tests/browser/webgpu/webgpu-particles.spec.ts) checks per-instance rendering. These independent tests do not compare the two engines' GPU shader outputs directly.
- The Node recording device checks dispatches, live counts and allocation ownership. Two fresh drivers each run twice at seed 73 with eight randomized lifetimes in [0.25, 1]. Reset rewinds the emitter and retains its bound driver. Respawning overwrites active slots. All four base buffers are reused and disposal destroys each once, even after repeated disposal. Create a new emitter and driver after disposal. Trail history and device loss need separate resource tests.
- Query compute support before requesting a driver. The unsupported fixture observes `UNSUPPORTED_GPU_FEATURE` before any buffer allocation. The caller explicitly selects a CPU emitter. With `collisions: "depth-buffer"`, a downward launch crosses the fallback Y = 0 plane and all four particles are removed. CPU mode cannot see rendered scene depth. Babylon also reports GPU particles unsupported on the NullEngine. Babylon can use transform feedback on WebGL2, whereas native GPU integration requires WebGPU.

## Reproduce

After `bun install --frozen-lockfile` and `bun run build`, run the following from the repository root with Node 22.22 or newer.

```sh
node --test tools/reference/babylon/particles.test.mjs
(cd packages/particles && bun run test)
```

With the [browser suite prerequisites](../playwright.config.ts) installed and the examples built, run the native browser checks.

```sh
bun run test:browser tests/browser/particles.spec.ts tests/browser/webgpu/webgpu-gpu-particles.spec.ts tests/browser/webgpu/webgpu-particles.spec.ts
```

The verification run used a targeted Playwright configuration serving the built particles demo at the two required origins. All eleven cases passed, including all four WebGPU cases and one live Babylon case that is now a recording. A runner without a WebGPU adapter can skip those cases. Hardware-specific performance, large populations, sub-emitters, mesh sampling and Babylon GPU compute remain outside this evidence.
