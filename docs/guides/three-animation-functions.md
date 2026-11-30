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
