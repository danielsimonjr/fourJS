# Three.js r187 clip and track function ledger

The counts cover methods defined by each reference class. Buffer constructors stored as configuration values are excluded. Tracks with any adapter use the common fourJS AnimationTrack, with BezierKeyframeTrack for explicit time/value handles.

## AnimationClip (11)

| Reference method                           | Native counterpart                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| static parse                               | parseThreeAnimationClip                                                                                              |
| static toJSON, toJSON                      | writeThreeAnimationClip                                                                                              |
| static CreateFromMorphTargetSequence       | createMorphSequenceClip                                                                                              |
| static findByName                          | findClipByName                                                                                                       |
| static CreateClipsFromMorphTargetSequences | createNamedMorphClips                                                                                                |
| resetDuration                              | fitClipDuration                                                                                                      |
| trim                                       | trimClipToDuration                                                                                                   |
| validate                                   | Native clip and track constructors validate during creation. Direct mutation of a stored value is outside that check |
| optimize                                   | optimizeClip                                                                                                         |
| clone                                      | cloneClip                                                                                                            |

## KeyframeTrack (14)

| Reference method                                                                                                                 | Native counterpart                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| static toJSON                                                                                                                    | writeThreeAnimationTrack                                                                             |
| InterpolantFactoryMethodDiscrete, InterpolantFactoryMethodLinear, InterpolantFactoryMethodSmooth, InterpolantFactoryMethodBezier | PackedKeyframeInterpolant with step, linear, smooth or bezier mode                                   |
| setInterpolation                                                                                                                 | Construct a new track with the selected mode or use createSmoothTrack                                |
| getInterpolation                                                                                                                 | interpolation                                                                                        |
| getValueSize                                                                                                                     | Components per key from its value adapter; packed interpolation exposes stride                       |
| shift, scale                                                                                                                     | retime(scale, offset)                                                                                |
| trim, clone                                                                                                                      | Same-name copy-producing methods                                                                     |
| validate                                                                                                                         | Native track constructor checks time order, value counts, type and interpolation-specific invariants |
| optimize                                                                                                                         | optimizeClip on a clip containing the track                                                          |

BooleanKeyframeTrack, ColorKeyframeTrack, NumberKeyframeTrack, StringKeyframeTrack and VectorKeyframeTrack each define zero additional methods. QuaternionKeyframeTrack defines one method, InterpolantFactoryMethodLinear. Its native equivalents are a quaternion-adapted linear track and packed quaternion interpolation.

## JSON exchange

writeThreeAnimationClip preserves an imported UUID, blend mode and JSON metadata. For newly authored clips it maintains a UUID per clip instance. Supply mapPath for application-specific target names. Numeric Catmull–Rom and Hermite segments are encoded as equivalent cubic Bézier curves, including distinct incoming and outgoing slopes. Three's tracks use float32 storage on import.

The Three Object JSON writer keeps clips attached to imported nodes when exporting a scene or a subtree. For native scenes, pass a `nodeAnimations` map to `writeThreeObject`. Each entry supplies that node’s clips in order. An empty list clears its attachments for the export. Nodes that share a clip reference the same definition in the file. [Scene export and playback comparisons](../../packages/fourjs/tests/three-scene-writing.test.mjs) Before playing a native position, scale or rotation clip, set the target node’s `transformAuthority` to `"animation"`.

`parseThreeObject` and `writeThreeObject` preserve up to four vertex-color morph targets, including color-only meshes and meshes with position, normal or tangent poses. Use one RGB or RGBA value per vertex and the same channel width for every color target. Normalized integer colors retain their storage, and half-float attributes export as numeric float32 values. Each mesh keeps its own influence weights and name-to-index dictionary when meshes share geometry. When a mesh omits its dictionary, the reader uses names from the first geometry morph stream, with numeric indices for unnamed targets. The writer preserves stream order and authored pose names. Multiple names can address one target in an animation track such as `.morphTargetInfluences[smile]`. To name targets on a native mesh, attach `new MorphWeights(weights, names)` in geometry target order. [Object JSON round-trip tests](../../packages/fourjs/tests/three-scene-morph-writing.test.mjs)

Three RGB tracks have three channels. Export opacity separately when it varies. The writer rejects timeline events, normalized quaternion splines and non-string discrete payloads, which have no lossless representation in this format.

[Three playback and serialization tests](../../packages/animation/tests/three-clip-writing.test.mjs) · [Three import tests](../../packages/animation/tests/three-clip.test.ts) · [Interpolation oracle tests](../../packages/animation/tests/packed-interpolant.test.mjs)
