# Three.js r187 animation function ledger

Counts describe methods introduced by each reference family. Private helpers, property accessors, and constructors are excluded. The multi-action playback counterpart in fourJS is AnimationActionMixer.

## AnimationMixer (9)

| Reference method | Native counterpart                                                   |
| ---------------- | -------------------------------------------------------------------- |
| clipAction       | action(clip, mode, root), cached by clip, native blend mode and root |
| existingAction   | existingAction(clip, mode, root), returning undefined on a miss      |
| stopAllAction    | stopAll                                                              |
| update           | advance                                                              |
| setTime          | setTime                                                              |
| getRoot          | target                                                               |
| uncacheClip      | uncache, releasing this clip across roots and blend modes            |
| uncacheRoot      | uncacheRoot                                                          |
| uncacheAction    | uncacheAction, selecting one native blend mode                       |

## AnimationAction (24)

| Reference method                               | Native counterpart                                                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| play, stop, reset                              | Same-name methods                                                                                                      |
| isRunning, isScheduled                         | running and scheduled getters                                                                                          |
| startAt, setLoop                               | Same-name methods, with native loop names                                                                              |
| setEffectiveWeight, getEffectiveWeight         | setWeight and effectiveWeight                                                                                          |
| fadeIn, fadeOut, stopFading                    | Same-name methods                                                                                                      |
| crossFadeFrom, crossFadeTo                     | source.crossFadeTo(destination, duration, warp). The native call also activates the destination and returns the source |
| setEffectiveTimeScale, getEffectiveTimeScale   | setTimeScale and effectiveTimeScale                                                                                    |
| setDuration, syncWith, halt, warp, stopWarping | Same-name methods                                                                                                      |
| getMixer, getClip, getRoot                     | mixer, clip and root                                                                                                   |

The native mixer accepts a resolved clip, an authored name from its root, or the UUID of an already cached imported clip. A clipsForRoot callback can supply the per-node clip arrays exposed by scene loaders. Actions default to the blend mode authored on the clip. On a scheduled action, the starting pose contributes immediately and local time starts advancing once the scheduled clock is reached.

[Optional-root differential tests](../../packages/animation/tests/action-roots.test.mjs) · [Native scheduling, blending, authority and playback tests](../../packages/animation/tests/action-mixer.test.ts)

## Pinned source modules

The r187 `src/animation` directory contains eight infrastructure modules and six concrete track modules. The table identifies the native entry points and the behavior exercised for each. Typed native tracks share the `AnimationTrack` implementation and select their value behavior through an adapter.

| r187 module             | Native entry points                                                                | Exercised behavior                                                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AnimationAction         | `AnimationAction`                                                                  | Signed playback, scheduling, halts and weighted crossfades. [Action tests](../../packages/animation/tests/action-roots.test.mjs)                                                                               |
| AnimationClip           | `AnimationClip`, `parseThreeAnimationClip`, `writeThreeAnimationClip`              | Clip duration, tracks, authored blend mode and JSON round trips. [Writing tests](../../packages/animation/tests/three-clip-writing.test.mjs)                                                                   |
| AnimationMixer          | `AnimationActionMixer`                                                             | Absolute seeking rewinds cached action clocks across roots, advances active actions and leaves evicted handles outside the seek. [Reference comparisons](../../packages/animation/tests/action-roots.test.mjs) |
| AnimationObjectGroup    | `AnimationTargetGroup`                                                             | Membership changes, shared channels and restoring individual targets. [Group tests](../../packages/animation/tests/target-group.test.ts)                                                                       |
| AnimationUtils          | `keyframeOrder`, `reorderKeyframeValues`, `clipFromFrameRange`, `makeAdditiveClip` | Key ordering, half-open frame cuts and additive reference poses. [Utility mapping](three-animation-binding-functions.md)                                                                                       |
| KeyframeTrack           | `AnimationTrack`, `BezierKeyframeTrack`, `createSmoothTrack`                       | Key validation, trimming and retiming, including interpolation at sampled clip boundaries. [Window comparisons](../../packages/animation/tests/sampled-window.test.mjs)                                        |
| PropertyBinding         | `createBinding`, `SceneAnimationTarget`, `parseThreeTrackPath`                     | Scene paths, named bones, morph indices and property binding. [Binding tests](../../packages/animation/tests/three-binding-ledger.test.mjs)                                                                    |
| PropertyMixer           | `PropertySampleMixer`, `AnimationActionMixer`                                      | Normal and additive accumulation, baseline restoration and write suppression. [Mixer comparisons](../../packages/animation/tests/property-sample-mixer.test.mjs)                                               |
| BooleanKeyframeTrack    | `booleanAdapter`                                                                   | Stepped visibility values. [Clip playback](../../packages/animation/tests/three-clip.test.ts)                                                                                                                  |
| ColorKeyframeTrack      | `colorAdapter`                                                                     | Native RGBA values and RGB clip interchange. [Clip writing](../../packages/animation/tests/three-clip-writing.test.mjs)                                                                                        |
| NumberKeyframeTrack     | `numberAdapter`                                                                    | Discrete and cubic scalar samples. [Interpolation comparisons](../../packages/animation/tests/sampled-window.test.mjs)                                                                                         |
| QuaternionKeyframeTrack | `quaternionAdapter`                                                                | Spherical interpolation across cuts and retiming. [Rotation comparisons](../../packages/animation/tests/sampled-window.test.mjs)                                                                               |
| StringKeyframeTrack     | `discreteAdapterFor<string>()`                                                     | Stepped string values and serialization. [Clip playback](../../packages/animation/tests/three-clip.test.ts)                                                                                                    |
| VectorKeyframeTrack     | `vector2Adapter`, `vector3Adapter`, `vector4Adapter`                               | Vector components, dimensions and interpolation. [Adapter tests](../../packages/animation/tests/adapter-surface.test.ts)                                                                                       |

## Incoming transitions

Use `destination.crossFadeFrom(source, seconds, warp).play()` to schedule an incoming transition and then start playback. Scheduling by itself leaves a stopped destination inactive. The existing `source.crossFadeTo(destination, seconds, warp)` starts it immediately. Both actions must use the same mixer. [Timing and weight comparisons](../../packages/animation/tests/action-controls-r187.test.mjs) include time warping and cancellation.

The original track buffer types are constructors stored on prototypes. The base time and value arrays use Float32Array. Boolean and string values use Array. The [binding comparisons](../../packages/animation/tests/clip-tools-r187.test.mjs) exercise the group factory that selects `PropertyBinding.Composite`. The method scan includes these five constructors in its catalogue.
