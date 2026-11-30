# Three.js r187 animation binding and utility functions

Each family counts its own public methods and documented extension hooks. PropertyBinding.Composite is counted as a nested class. Its constructor and functions assigned to individual instances are described separately.

## AnimationUtils (8)

| Reference method | Native counterpart                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| convertArray     | Preserve an input already using the requested constructor, otherwise use Array.from or the typed-array constructor |
| isTypedArray     | ArrayBuffer.isView(value) with DataView excluded                                                                   |
| hasTangents      | Test for both incoming and outgoing handles on the keyframe settings                                               |
| getKeyframeOrder | keyframeOrder                                                                                                      |
| sortedArray      | reorderKeyframeValues                                                                                              |
| flattenJSON      | flattenThreeKeyframes                                                                                              |
| subclip          | clipFromFrameRange                                                                                                 |
| makeClipAdditive | makeAdditiveClip                                                                                                   |

## AnimationObjectGroup (5)

| Reference method         | Native counterpart                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| add, remove, uncache     | Same-name methods on AnimationTargetGroup                                                            |
| subscribe_, unsubscribe_ | Resolve the group's animationBinding channel and release inactive subscriptions with uncacheBindings |

## PropertyBinding (6)

| Reference method        | Native counterpart                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------ |
| static create           | createBinding or a SceneAnimationTarget binding for scene channels                   |
| static sanitizeNodeName | sanitizeAnimationNodeName                                                            |
| static parseTrackName   | parseThreeTrackPath                                                                  |
| static findNode         | findAnimationNode                                                                    |
| bind, unbind            | Resolve and release native bindings through mixer action activation and deactivation |

The r187 constructor installs two further per-instance operations, getValue and setValue. Native PropertyBinding.get and set use the native value type. Composite introduces four own methods, getValue, setValue, bind and unbind. AnimationTargetGroup implements a shared channel with typed reads, writes and individual member binding lifetimes.

## PropertyMixer (5)

| Reference method                        | Native counterpart                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------- |
| accumulate                              | AnimationActionMixer accumulates and normalizes active weighted actions per bound channel |
| accumulateAdditive                      | Native additive actions apply each adapter's additive rule after normal blending          |
| apply                                   | advance evaluates and writes the resulting bound pose                                     |
| saveOriginalState, restoreOriginalState | First action activation captures a baseline. Last action deactivation restores it         |

PropertySampleMixer exposes all five operations directly on a native property binding. Supply absolute or additive values to accumulate or accumulateAdditive, call apply once per pose, and use saveOriginalState or restoreOriginalState to manage the baseline. Tests compare six value kinds against the r187 mixer, including write suppression. [Standalone mixer tests](../../packages/animation/tests/property-sample-mixer.test.mjs)

[Reference path and legacy keyframe tests](../../packages/animation/tests/three-binding-ledger.test.mjs) · [Composite membership and binding tests](../../packages/animation/tests/target-group.test.ts) · [Native blending tests](../../packages/animation/tests/action-mixer.test.ts) · [Ordering and clip utility tests](../../packages/animation/tests/clip-tools.test.ts)
