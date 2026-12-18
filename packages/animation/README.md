# @fourjs/animation

Animation system — the animation pillar (Part III). Part of [fourJS](../../README.md).

Implements §14–§18 (§100, Part III) of [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 4 (§107). All durations are in seconds. Linear quaternion tracks use shortest-arc slerp. Hermite quaternion tracks interpolate signed components and normalize the result.

## What's here

- **Easing** — the 34-name registry (`EASINGS`, `EASING_NAMES`, `resolveEasing`) covering the §15 families: quadratic through quintic, sine, circular, exponential, back, elastic, bounce, and a closed-form damped spring.
- **Tweens** — `Tween` / `tween()` builder with repeat semantics and the `TweenState` lifecycle.
- **Value adapters** — `numberAdapter`, `vector2Adapter`/`vector3Adapter`/`vector4Adapter`, `quaternionAdapter` (slerp), `colorAdapter`, `booleanAdapter`/`discreteAdapter`, and `detectAdapter`; primitives return values, reference types mutate `out` in place (`ValueAdapter.mutatesInPlace`).
- **Property binding** — `createBinding` / `PropertyBinding`: paths resolved once, in-place writes that preserve identity and change hooks. Conflicting writers resolve last-started-wins via a claim registry shared by tweens and the mixer.
- **Timelines** — `Timeline` with elapsed-space markers, seek suppression / `replayOnSeek`, and nestable `TimelineChild` entries.
- **Clips and tracks** — `AnimationTrack` / `AnimationClip` (§17 shape; step, linear, and cubic interpolation) with clip events.
- **Playback** — `AnimationMixer` (`prepare()` + `play()`, translation and rotation root-motion options) and `AnimationSystem` (priority 300, fixed-step advance, auto-untracks finished animations).

The animation controller supports state transitions and blend trees. Bone transforms and morph weights can be animation targets. Physics-animation blending uses the scene’s `PoseTarget` in `@fourjs/physics`.

## Procedural clips

Use `createRotationClip(duration, axis)` for one local turn and `createScaleAxisClip(duration, axis)` to scale that axis from zero to one. The axis defaults to X. `createShakeClip(duration, scale, random)` animates local position, and `createPulsationClip(duration, amplitude, random)` animates uniform scale. Both sample the supplied random source at clip creation and play back the stored keys.

Set a scene node’s `transformAuthority` to `"animation"` before playing transform clips. For example, `new AnimationMixer(mesh).play(createRotationClip(2, "y"))` turns a mesh once in two seconds when the mixer advances. `createVisibilityClip(duration)` hides the target at the halfway point and restores it at the final key. `createMaterialColorClip(duration, colors, path?)` interpolates RGBA values on `material.baseColor` by default. Supply `"material.color"` for an unlit material.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/animation`; publishes as `@danielsimonjr/fourjs-animation`.

Use `makeAdditiveClip(source, referenceTime, referenceClip)` to apply authored motion over another pose in an additive layer. The reference defaults to the first instant of the source clip. Quaternion tracks compose local rotational differences.

`AnimationClipGroup(clip, ...targets)` resolves a clip against multiple objects. Call `group.sample(localTime)` to evaluate each track once for all members. Targets can join and leave during playback.

`optimizeClip(clip)` removes redundant keys from held values and constant linear spans. It retains endpoints, event times, cubic tangents and custom samplers.

`subclip(clip, start, end, name)` extracts an interval in seconds for independent playback, including event markers at both boundaries. A cut between keys preserves the source interpolation, including cubic motion and authored Hermite tangents. Use `cloneClip` to copy a sampled cut and its underlying cloneable tracks, including nested cuts.

`createMorphSequenceClip("walk", [2, 4, 7], { fps: 12 })` crossfades between target indices. Play it on a native `MorphWeights` component or set `weightPath` to an indexed property of another mixer target. Set `loop: false` to hold the final target. `createNamedMorphClips(names, options)` groups numbered pose names such as `walk001` and `walk002` into separate playable clips.

### Independent clip actions

`AnimationActionMixer` blends independently controlled clips on one target.
Use `mixer.action(clip)` to retrieve a cached action, then call `play()`.
Actions on different paths contribute independently. Normal weights under one
leave the unused fraction at the target's original pose. Weights over one are
normalized. Choose `mixer.action(deltaClip, "additive")` to apply weighted
deltas after the normal pose. Stopping the last action on a property restores
its original value if the mixer still owns it.

```ts
const mixer = new AnimationActionMixer(character);
const walk = mixer.action(walkClip).play();
const run = mixer.action(runClip);
walk.crossFadeTo(run, 0.4, true);
mixer.advance(deltaSeconds);
```

`startAt` schedules an action in absolute mixer seconds. Each action supports
signed speed, pause, weight, finite repeats, ping-pong, endpoint clamping,
fades and time-scale warps. The optional mixer event callback reports signed
loop crossings and completion after the blended pose has been written.
`AnimationMixer` continues to provide single-clip marker replay and extracted
root motion. Use `AnimationClipGroup` to sample one clip across many targets.

### Editing authored keyframes

`track.clone(path?)` creates independent keys and tangents, optionally rebinding
the copy to a different property path. `track.retime(scale, offset)` scales key
times and shifts them in seconds. Hermite tangents retain their derivative units
under the new clock, including quaternion derivatives. `track.trim(start, end)`
keeps keys inside an inclusive interval at their original times. An interval
between keys retains the preceding key. Use `subclip` to sample new boundary
poses and restart a clip's clock at zero.

### Bézier time handles

`BezierKeyframeTrack` accepts `inHandles` and `outHandles` as flattened
(time, value) pairs in key order, one pair per component. Each component
solves for the curve parameter at the requested time. Scalar, vector, color
and quaternion curves work through native mixers; quaternion outputs are
normalized. Omitting both handle arrays selects the adapter's linear
interpolation. Cloning, trimming and retiming preserve the authored handles.

`createSmoothTrack(options, endings)` derives tangents from the adjacent
secants at each key. Choose `natural` for a one-sided endpoint slope, `flat`
for a zero derivative, or `wrap` to include the far side of a repeating curve.
For a seamless loop, match the first and last values and wrap both endpoints.
The resulting native Hermite track retains its derivatives for glTF export.

### Saving authored clips

`serializeAnimationClip(clip)` returns versioned native JSON text;
`parseAnimationClip(text)` reconstructs the clip, including typed keys,
explicit duration, markers, Hermite derivatives and Bézier time handles.
Discrete keys and marker payloads accept JSON values. Opaque application
objects in event payloads require an application-specific representation.
For tracks with custom adapters or procedural samplers, pass a
`ReadonlyMap<string, AnimationTrackCodec>` as the second argument to both
functions. On write, the first matching codec supplies the track's JSON data.
On read, the stored identifier selects the decoder from the supplied map.

### Binding clips to a scene hierarchy

Pass `new SceneAnimationTarget(root)` to a mixer to bind track paths such as
`Hand.position.x`, `Rig/Left/Hand.scale`, or `.bones[Wrist].quaternion`.
An initial dot selects the root. A single name or node ID finds the first
matching node in traversal order. A slash-separated path selects direct
children at each step. The selected descendant's transform authority governs
writes, and renaming it after playback starts preserves the existing binding.

Use bracket indices for array slots. Double-quoted bracket keys can contain
dots or other separators, as in `["Hand.L"].position.x`. Named morph tracks
such as `Face.morphTargetInfluences[Blink]` accept a caller-supplied
`(node, name) => index` resolver as the second `SceneAnimationTarget` argument.

### Sharing an action mixer across objects

`new AnimationTargetGroup(...targets)` is a mixer root for objects with
matching animated properties. Every active clip track samples once per mixer
step, and active targets receive the same blended pose. The first active
member supplies the shared rest pose for a partial-weight blend. Stopping
the last action restores each member's own captured property value. A single
clip mixer retains its normal stop behavior.

`group.remove(target)` freezes that member's current pose and caches its
resolved bindings. `group.add(target)` reactivates those bindings.
`group.uncache(target)` discards them so a later add resolves replacement
property owners. Call `group.uncacheBindings()` to discard inactive channels
when reusing the group for another clip library. Names and skeletons can differ between members when each
member is a `SceneAnimationTarget` resolving the same authored track paths.

Assign `group.mask = new AnimationGroupMask(["arm", "hand"])` to select
members by exact target name. Pass `AnimationGroupMaskMode.Exclude` as the
second constructor argument to invert the selection. After editing names,
mode or `disabled`, call `group.syncWithMask()`. Excluded members keep their
last pose and release their animation claims. Clear the mask with
`group.mask = null` or permanently unbind excluded members with
`group.removeUnmaskedAnimations()`. See the [Babylon.js animation comparison](../../docs/BABYLON-ANIMATION.md).

### Clip and source-frame utilities

`findClipByName` looks up a clip in a list or a loaded collection's `clips`.
`cloneClip` copies authored tracks and marker records. `fitClipDuration` uses
the final key or marker time, and `trimClipToDuration` retains authored keys up
to the supplied duration. `clipFromFrameRange(clip, start, end, fps)` selects
keys and markers in a half-open frame range, drops empty channels, and shifts
the first retained time to zero. `subclip` remains the sampler for exact
time boundaries.

`trackFromFrames` builds a typed track with a value selector for sparse,
unordered frame records. For packed buffers, `keyframeOrder` and
`reorderKeyframeValues` apply the same stable order to each channel and
preserve array or typed-array storage.

### Three.js animation interchange

`parseThreeAnimationClip(clipJson, options?)` imports the parsed object produced by Three.js r187 `AnimationClip.toJSON()`. It preserves the clip UUID, duration, user data and blend mode. The importer rounds numeric keys and Bézier handles to float32 before applying the frame rate, matching r187 at fractional-frame transitions. Tracks support scalar, vector, color, quaternion, boolean and string keys with their authored step, linear, smooth or Bézier interpolation. RGB colors gain an opaque alpha channel. Packed morph channels become independently bound weight tracks.

Play an imported clip using `new AnimationActionMixer(new SceneAnimationTarget(root)).action(clip).play()`. Set transform authority to `"animation"` on animated nodes. Named nodes, dotted node names, bones and root-relative transforms keep their authored targets; pass a morph-name resolver to `SceneAnimationTarget` for named influence slots. Three.js `rotation` vectors, scalar angle channels and rotation-order tracks bind automatically to the native quaternion. Angles are in radians. Use `setAnimationEulerRotation(node, new Euler(x, y, z, order))` to retain authored turns and choose any of the six intrinsic orders. Uninitialized targets start from the current quaternion in XYZ order. A later quaternion write updates the Euler angles seen by the next scalar track. Supply `mapPath(name)` for application-specific properties. Keys require strictly increasing times. The loader reads explicit times and values or sparse legacy key records.

[Packed interpolants and r187 method equivalents](../../docs/guides/three-interpolants.md) covers arbitrary numeric strides, reusable output buffers and custom interval evaluation.

[Binding and utility method equivalents](../../docs/guides/three-animation-binding-functions.md) describes node selectors, grouped channels and sparse legacy track records.

[Three.js r187 animation function equivalents](../../docs/guides/three-animation-functions.md) documents action and mixer operations, optional roots, and blend-mode cache keys.

PropertySampleMixer accepts a native property binding and independently sampled absolute or additive values. Call accumulate or accumulateAdditive for each contribution, then apply once per frame. It captures a rest pose, suppresses redundant writes and supports explicit saveOriginalState and restoreOriginalState.

[Three clip and keyframe function equivalents](../../docs/guides/three-animation-clips.md) documents native-to-Three JSON export, property-path mapping and animation formats.

An action defaults to its clip’s authored blend mode. Action lookup accepts an exact clip name on the binding root or a cached imported clip UUID. For imported Object JSON, pass a clipsForRoot callback backed by nodeAnimations when clips are stored outside the target.
