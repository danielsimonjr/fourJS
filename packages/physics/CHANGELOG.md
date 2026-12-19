# @fourjs/physics

## 0.2.2

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/core@0.2.0
  - @fourjs/motion@0.2.1
  - @fourjs/scene@0.2.1

## 0.2.0

### Minor Changes

- a188596: Propagate §46 named layers into §24 collision filtering: `Collider.enableLayerFiltering` derives a collider's membership from its node's layer mask and its filter from an authored layer mask, with `syncLayerFilter`, `setLayerFilter` and `disableLayerFiltering` for the live cases.
- 94bbccd: Link in-document rig targets by node ID across scene saves and restores. Encode joint body endpoints by ID with `JointBodyReferences` for host-owned physics records.
- 9f81508: Draw live constraint anchors and capture linear force commands for debug overlays in 2D and 3D physics worlds.

### Patch Changes

- ccabb2c: Project node-space declarations into clip coordinates with an opt-in NodeSpaceView. Screen and viewport UI now require an explicit local-plane body mapping during registration.
- cabb47f: Add fixed-distance and parallel-shaft gear projections to PhysicsWorld. Support CPU particle spring fields and named particle channels that survive dense slot moves.
- 49c4c10: Use one numeric checksum encoder for diagnostics and physics. The core package exports CHECKSUM_SEED and appendChecksumFloat. Soft-body checksums reject values that cannot be quantized safely. Valid replay digests stay unchanged.
- 736c15f: Convert live mass edits to kilograms and publish derived mass in authored units. Refuse snapshots and replays with incompatible scales before solver mutation. Preserve fractional rest time across Rapier sleep steps and snapshots.
- Updated dependencies [dab3949]
- Updated dependencies [87e6418]
- Updated dependencies [cd06bfb]
- Updated dependencies [d628bfb]
- Updated dependencies [efa334e]
- Updated dependencies [f6f1f5e]
- Updated dependencies [53cd36a]
- Updated dependencies [9ab8d2b]
- Updated dependencies [8977dbc]
- Updated dependencies [1e832da]
- Updated dependencies [599e76b]
- Updated dependencies [e75111f]
- Updated dependencies [f65fdf3]
- Updated dependencies [6a08ac1]
- Updated dependencies [d4ca393]
- Updated dependencies [479d9d7]
- Updated dependencies [b3d89fb]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [de116a3]
- Updated dependencies [51c6f52]
- Updated dependencies [40436fb]
- Updated dependencies [c5e1617]
- Updated dependencies [7b0dce9]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [37d1f40]
- Updated dependencies [3404113]
- Updated dependencies [e74b6aa]
- Updated dependencies [aa86b77]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [a86cb3a]
- Updated dependencies [7a843da]
- Updated dependencies [987525a]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [04a47db]
- Updated dependencies [fad9ac2]
- Updated dependencies [bb4b754]
- Updated dependencies [bc92d43]
- Updated dependencies [0f34a78]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [ccabb2c]
- Updated dependencies [bd37c43]
- Updated dependencies [ac299bb]
- Updated dependencies [8288366]
- Updated dependencies [64ecb31]
- Updated dependencies [acf1203]
- Updated dependencies [6d30c13]
- Updated dependencies [6f0d953]
- Updated dependencies [2e58336]
- Updated dependencies [4caa719]
- Updated dependencies [84492cc]
- Updated dependencies [aa86b77]
- Updated dependencies [3f6e4d3]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [0890d0d]
- Updated dependencies [8f28e96]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [bd578b4]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [14fb2da]
- Updated dependencies [99938b6]
- Updated dependencies [3f2c800]
- Updated dependencies [2f7db75]
- Updated dependencies [3d4f60d]
- Updated dependencies [880688c]
- Updated dependencies [eb72dc6]
- Updated dependencies [ffd5e1d]
- Updated dependencies [385daef]
- Updated dependencies [61c27a4]
- Updated dependencies [e70ded2]
- Updated dependencies [94bbccd]
- Updated dependencies [1e91092]
- Updated dependencies [7c990a9]
- Updated dependencies [e4ab01d]
- Updated dependencies [8977dbc]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [9ef0c7f]
- Updated dependencies [1809980]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [9283d64]
- Updated dependencies [dc61c0f]
- Updated dependencies [9f0d232]
- Updated dependencies [5db9356]
- Updated dependencies [1c43e8c]
- Updated dependencies [92f5f68]
- Updated dependencies [009f724]
- Updated dependencies [e618f35]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [55dfb53]
- Updated dependencies [397b378]
  - @fourjs/scene@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/motion@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Patch Changes

- Updated dependencies [3f48b1d]
  - @fourjs/motion@0.1.0

### Minor Changes

- 13748d1: Add optional `ForceField.sampleTorque` (always N·m) and per-entry `wakesSleepingBodies` so a field can twist a body and opt into waking sleepers without defeating §32. Route §42's `warnAuthorityConflict` through `devWarnOnce`.
- 13748d1: Add optional `ForceField.sampleAll` (stride-3 SoA, binary64 out-params) so `ForceFieldSystem` can apply a §27 field to many bodies in one call, and fold steering's private intercept-time quadratic into `interceptTime`'s export via `{ onMiss, validateSpeed }`.

### Patch Changes

- Updated dependencies [13748d1]
- Updated dependencies [13748d1]
  - @fourjs/scene@0.0.1
  - @fourjs/motion@0.1.0
