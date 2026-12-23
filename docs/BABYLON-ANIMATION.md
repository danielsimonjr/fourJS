# Babylon.js animation comparison

Reference [@babylonjs/core 9.40.0 Animations](https://unpkg.com/@babylonjs/core@9.40.0/Animations/index.d.ts).
The comparison uses fourJS clip-local seconds and explicit mixer ownership (§§16–19, 42).
A matching workflow only establishes the behavior described here. It gives no assurance of file interchange.

## Target masks

The [mask contract](https://unpkg.com/@babylonjs/core@9.40.0/Animations/animationGroupMask.d.ts)
and [group implementation](https://unpkg.com/@babylonjs/core@9.40.0/Animations/animationGroup.pure.js)
separate membership queries from group playback. fourJS implements this distinction
in [group-mask.ts](../packages/animation/src/group-mask.ts) and
[target-group.ts](../packages/animation/src/target-group.ts).

```ts
import {
  AnimationGroupMask,
  AnimationGroupMaskMode,
  AnimationTargetGroup,
  createBinding,
} from "@fourjs/animation";

const arm = { name: "arm", weight: 0 };
const leg = { name: "leg", weight: 0 };
const group = new AnimationTargetGroup(arm, leg);
const mask = new AnimationGroupMask(["arm"]);
group.mask = mask;
const channel = createBinding(group, "weight");
channel.set(0.4); // arm = 0.4, leg = 0
mask.mode = AnimationGroupMaskMode.Exclude;
group.syncWithMask();
channel.set(0.8); // arm = 0.4, leg = 0.8
```

| Operation                                    | Observable result                                                                                                                                                                                    |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Construct or edit the name list              | Names are case sensitive and deduplicated. All targets with a listed name match. Missing or non-string names match no entry.                                                                         |
| Query a disabled mask                        | `hasTarget` still reports membership and `retainsTarget` applies the mode. The group bypasses the disabled mask on synchronization.                                                                  |
| Assign a different mask or clear with `null` | The active set changes immediately in insertion order. `size` reports recipients. `cachedSize` includes suppressed and manually removed members.                                                     |
| Edit, rename or share                        | Call `syncWithMask()` on each affected group between steps. A new member uses the current filter at insertion.                                                                                       |
| Suppress and resume                          | Writes stop and ownership is released. Rejoining an active action captures the current property for restoration when playback stops. Unchanged members keep their prior claim and restoration value. |
| Prune with `removeUnmaskedAnimations()`      | Suppressed members and bindings are discarded. Manually removed members stay cached. Clearing a mask cannot resurrect a pruned member.                                                               |

The fourJS group shares one clock and samples each track once. Resumed members receive the current pose at the next write. Babylon can pause and restart separate animatables. The filter acts on each group member's own name, never on a nested bone path. Even suppressed members must expose compatible channels. The independent `AnimationClipGroup.sample` utility does not apply this filter.

[Group mask tests](../packages/animation/tests/group-mask.test.ts) cover list operations, sharing, pruning, writer conflicts, one sample per track and separate restoration poses. Run `bun run --filter @fourjs/animation test` after building workspace dependencies.

## Playback evidence for [#1760](https://github.com/danielsimonjr/fourJS/issues/1760)

After building workspace dependencies, run `node --test tools/reference/babylon/playback.test.mjs`.
The [six comparisons](../tools/reference/babylon/playback.test.mjs) replay fourJS against
targets and events recorded after every step from Babylon 9.40.0 with a NullEngine
and explicit scene deltas in milliseconds. Frame 12 at 24 fps
is 0.5 seconds in fourJS. A zero-duration tick established Babylon's clock
at startup and at pause and restart boundaries.

- Both engines select the same targets for inclusion, exclusion and disabled masks, including two distinct objects named hand. Reassigning the same mask reference has no effect. Call `syncWithMask()` after edits.
- Pause freezes the pose and event list. Babylon `restart()` corresponds to fourJS `resume()`. The arm stays active and carries the event sequence at frames 3, 12, 12 and 18. The two frame-12 events fire in authored order. This comparison does not cover independent events on masked members.
- Ordinary stop freezes both poses. Pruning the two hands mid-playback leaves one authored target. In the recorded run Babylon 9.40.0 advanced the surviving arm from frame 18 to 24 after a subsequent group stop. fourJS stops at 18 and releases the writer. The test notes that difference.
- Re-enabling the hands after a quarter-second gap produces frame 12 on Babylon's hand clocks while the arm reaches frame 18. All three fourJS members receive the frame-18 pose.
- The [native scene test](../packages/animation/tests/group-mask.test.ts) transfers a pruned hand to another mixer, completes the arm clip, stops the hand clip and acquires both positions again without an ownership warning. The nodes retain their declared animation authority throughout.

## Other workflows and outstanding checks

Evidence paths below are relative to [packages/animation](../packages/animation/).

| Babylon.js reference                           | fourJS evidence                                                      | Remaining comparison                                                                                                                                                                                              |
| ---------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Animation keys and ranges                      | `src/track.ts`, `src/clip-tools.ts`, `tests/sampled-window.test.mjs` | Convert frames to seconds with a declared rate. Check coincident boundary keys, per-key tangents, step changes and fractional frames before importing Babylon data. The frame selector uses a half-open interval. |
| Animatable and RuntimeAnimation                | `src/action.ts`, `tests/action-mixer.test.ts`                        | Once, repeat and ping-pong modes exist. Compare relative and constant looping, speed changes, synchronization and seek across multiple loops.                                                                     |
| AnimationEvent                                 | `src/clip.ts`, `tests/mixer.test.ts`                                 | Native events report forward crossings in (start, end]. Specify handling of Babylon's one-shot events on restart, rewind and snapshot restore.                                                                    |
| EasingFunction and AnimationPropertiesOverride | `src/easing.ts`, `tests/easing.test.ts`, `src/action-mixer.ts`       | Compare parameterized curve samples and target-level blend overrides with explicit action weights. Similar curve names alone give no numeric guarantee.                                                           |
| AnimationGroup and additive conversion         | `tests/target-group.test.ts`, `src/additive-clip.ts`                 | Compare distinct target clips, frame normalization, additive quaternion order and lifecycle callbacks under masking.                                                                                              |
| OptimizeAnimations                             | `src/optimize-clip.ts`, `tests/target-group.test.ts`                 | Native redundant-key removal and sharing differ from destructive scene-wide runtime merging. Check event order, binding ownership and pose equality before merging.                                               |
| AnimatorAvatar and RootMotionClip              | `src/scene-target.ts`, `tests/root-motion.test.ts`                   | Explicit translation and rotation tracks exist. Validate bind-pose retargeting and foot-contact travel inference on different rigs, including turns and wraparound.                                               |
| PathCursor                                     | `src/tween.ts`, `tests/tween.test.ts`                                | A tween can drive a parameter. Verify normalized path wrapping, endpoint callbacks and 2D-to-3D plane mapping separately.                                                                                         |

Prioritize fixture-based frame conversion and event semantics before heterogeneous groups. Retargeting and inferred root motion require rig and coordinate-system fixtures. Preserve deterministic replay and single-writer ownership in each step.
