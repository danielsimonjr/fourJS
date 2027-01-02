# @fourjs/input

## 0.3.5

### Patch Changes

- ed2da1b: Add editable materials, sprite and rig helpers, typed uniform snapshots and three camera control imports. Clear held movement when a view loses focus and clean up pointer capture on disposal.
- Updated dependencies [3929d7f]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [53e2a9c]
  - @fourjs/geometry@0.6.0
  - @fourjs/scene@0.4.0
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.3.4

### Patch Changes

- Updated dependencies [5b7d2f5]
  - @fourjs/geometry@0.5.2

## 0.3.3

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/geometry@0.5.1
  - @fourjs/math@0.3.1
  - @fourjs/scene@0.3.1

## 0.3.2

### Patch Changes

- 2b1160e: Apply the click threshold at release even when the platform omits a move event. Recompute the picking transform when switching from a per-view override to the model matrix.
- 8dbf01c: Security review fixes for content that an application loads.

  - glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
  - The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
  - A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
  - An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
  - Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
  - Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.

- Updated dependencies [89e52d9]
- Updated dependencies [4699504]
- Updated dependencies [d07084d]
- Updated dependencies [4734b27]
- Updated dependencies [654e54c]
- Updated dependencies [9868dad]
- Updated dependencies [fa21a21]
- Updated dependencies [44b8847]
- Updated dependencies [075fa77]
- Updated dependencies [1ca3ec0]
- Updated dependencies [cd754e0]
- Updated dependencies [5cb4989]
  - @fourjs/geometry@0.5.0
  - @fourjs/scene@0.3.0
  - @fourjs/core@0.2.1

## 0.3.1

### Patch Changes

- Updated dependencies [4fdcda6]
  - @fourjs/geometry@0.4.1

## 0.3.0

### Minor Changes

- 1af4947: Load glTF material variants and select or reset them per scene instance. Forward gamepad connection and disconnection events through the scene input system.

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/geometry@0.4.0
  - @fourjs/core@0.2.0
  - @fourjs/scene@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [925e39c]
  - @fourjs/geometry@0.3.0

## 0.2.0

### Minor Changes

- dab3949: Accept registered physics world options, managed input and GPU context preferences in Application. Add typed wheel, double-click, gamepad and two-pointer events for scene nodes.
  Add indexed scene snapshots, an oblique camera, viewport depth clears and expanded accessibility state.
- 5c5f11b: Support cursor-centered wheel, mouse-drag, and pinch zoom for MapControls and OrbitControls with perspective and orthographic cameras. Keep continuous flight steering during pointer cancellation and preserve drag translation under scaled camera parents. Add transform handle visibility controls and hover and drag events. Support remapped Arcball mouse controls, multitouch transforms and transferable camera views. Match trackball pan, pinch and roll as a third or fourth pointer joins and leaves.
- a69316f: Add runtime custom raycast callbacks to CPU picking and preserve the strategy in scene documents.
- 1a3ddbc: Add opt-in camera-axis drag rotation with configurable gesture selection, and expose the changed button on scene pointer events.
- 62db26d: Notify FlyControls listeners when flight movement or rotation changes the view.
- 2645d42: Preserve double-sided glTF materials on scene import and export, and honor material sides in triangle-ray and GPU ID picking, including reflected geometry.
- 4d1eb4f: Use each camera's projection range for picking and start parallel scene rays on the camera plane. Preserve gestures across siblings, expose the next hit on pointer leave and release uncaptured contacts on subtree or surface exit.
- 8d7cdee: Display drag-selection rectangles and return normalized device coordinates for native scene selection.
- 3757d34: Add six-axis free-flight camera controls with keyboard translation and roll, pointer steering, drag-to-look and automatic forward movement.
- 42b4657: Support native R8 and RG8 normalized byte textures, partial uploads, mips and slice operations. Atlas pages, CPU alpha picking, cube light probes and material image export preserve sampler channel defaults.
- 6d30c13: Query oriented bounds against points, spheres, planes, rays and other boxes. Picking can refine a candidate's axis-aligned envelope with a local-space oriented box.
- 1f5ad29: Expose face indices and barycentric coordinates on exact triangle picks and interpolate native vertex streams at the hit.
- 53439f5: Honor submitted triangle intervals and material sides in native mesh picking and report the source material slot.
- 3bff3e4: Pick point clouds and line lists, strips and loops with a world-space tolerance and inspect both closest positions and source indices.
- c36bec7: Add pickablesOnLayers to restrict pointer targets to selected scene layers for synchronous ray hits and asynchronous GPU results.
- 016a825: Navigate with damped, unlocked press-relative steering, yaw-relative keyboard movement, pointer-directed travel and optional vertical constraints.
- 1c8f77c: Select objects and individual instances within a camera-space drag rectangle.
- eb72dc6: Support reversed zero-to-one camera projections for picking, culling, frustum guides, wide lines, planar reflections, and CPU Gaussian projection.
- 9283d64: Query capsule contacts against triangles and transformed static meshes. The triangle hierarchy returns the deepest contact, closest points, normal and source triangle index.
- 8759866: Enumerate candidate triangle faces for custom ray, sphere, box and capsule collision tests, including transformed world-space scene snapshots.
- 24861ec: Expose local hierarchy bounds on static triangle collision indices and visualize each node with a native line mesh.
- bc5a02e: Add pointer-driven, axis-constrained translation, rotation and scaling with local and world frames, snapping, and cancellable edits.
- 522494b: Constrain translated objects to parent-space position bounds during transform handle drags.
- 1fb4f64: Pick wide-line centerlines with pixel or world diameters, viewport-aware clipping, and source segment contact points.
- 2306dc3: Forward pointer, keyboard and wheel input from a browser canvas to existing scene input adapters and camera controls in an offscreen rendering worker.
- 6f7ed42: Track WebXR target rays and grips with native scene groups, relay selection and squeeze events and pick scene objects from tracked controllers.

### Patch Changes

- f6f1f5e: Add camera-facing textured sprites with anchored screen rotation, perspective scaling, and matching CPU and GPU picking.
- fad9ac2: Select level-of-detail subtrees independently for each camera. Nested LOD groups support interpolated world transforms, CPU and GPU picking, and shared shadow maps.
- 521887e: Point and line picking now follows live geometry draw ranges, including edits after the pickable is created.
- 04d12d2: Pick the closing segment of a line loop when its draw range contains a single vertex.
- 397efa8: Query all scene intersections from a world or camera ray, with layer selection, distance limits, primitive details, current skinned and morphed poses, and stable instance and batch IDs.
- 1c15040: Honor live geometry draw ranges in direct and static-index ray picking, including draws starting between original faces.
- 60e5886: Use the same watertight ray-triangle test for scene picking, static triangle queries and math intersections. Return optional barycentric weights from rayTriangleParameter.
- Updated dependencies [dab3949]
- Updated dependencies [87e6418]
- Updated dependencies [d17c6de]
- Updated dependencies [98c0907]
- Updated dependencies [48cc7aa]
- Updated dependencies [4cd9f30]
- Updated dependencies [f5ee5a3]
- Updated dependencies [be1cb1a]
- Updated dependencies [cd06bfb]
- Updated dependencies [c4e7f92]
- Updated dependencies [0db4c81]
- Updated dependencies [982aa48]
- Updated dependencies [d628bfb]
- Updated dependencies [efa334e]
- Updated dependencies [f6f1f5e]
- Updated dependencies [57dca7f]
- Updated dependencies [53cd36a]
- Updated dependencies [9ab8d2b]
- Updated dependencies [8977dbc]
- Updated dependencies [1e832da]
- Updated dependencies [0fe4910]
- Updated dependencies [9ac6c96]
- Updated dependencies [599e76b]
- Updated dependencies [c21cb06]
- Updated dependencies [e75111f]
- Updated dependencies [46c6e82]
- Updated dependencies [f65fdf3]
- Updated dependencies [3ea1897]
- Updated dependencies [0e54ae5]
- Updated dependencies [40a655f]
- Updated dependencies [93fd453]
- Updated dependencies [6a08ac1]
- Updated dependencies [496bfd0]
- Updated dependencies [e80d7ec]
- Updated dependencies [4a62f71]
- Updated dependencies [081ccc3]
- Updated dependencies [7d49a00]
- Updated dependencies [b064b13]
- Updated dependencies [479d9d7]
- Updated dependencies [15b0dd6]
- Updated dependencies [82288f7]
- Updated dependencies [98bfd2c]
- Updated dependencies [b3d89fb]
- Updated dependencies [e9f73e8]
- Updated dependencies [bd5e2f1]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [6a87a93]
- Updated dependencies [e5be895]
- Updated dependencies [31c8678]
- Updated dependencies [b9f2f21]
- Updated dependencies [3312def]
- Updated dependencies [de116a3]
- Updated dependencies [7edc094]
- Updated dependencies [eb88321]
- Updated dependencies [225d9ff]
- Updated dependencies [51c6f52]
- Updated dependencies [40436fb]
- Updated dependencies [c5e1617]
- Updated dependencies [b2d0104]
- Updated dependencies [44f78c6]
- Updated dependencies [dc8ac75]
- Updated dependencies [a3e4e01]
- Updated dependencies [a5eafed]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [5ead50a]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [9020063]
- Updated dependencies [0d00f0e]
- Updated dependencies [3afeede]
- Updated dependencies [7a8af19]
- Updated dependencies [124694b]
- Updated dependencies [37d1f40]
- Updated dependencies [87f16bb]
- Updated dependencies [ac5acb1]
- Updated dependencies [0298400]
- Updated dependencies [ce45822]
- Updated dependencies [bb557c0]
- Updated dependencies [51f6f95]
- Updated dependencies [af34c3f]
- Updated dependencies [d882f75]
- Updated dependencies [7094a74]
- Updated dependencies [173194e]
- Updated dependencies [2e138e1]
- Updated dependencies [3404113]
- Updated dependencies [fb9c997]
- Updated dependencies [dae7faf]
- Updated dependencies [2645d42]
- Updated dependencies [60ef75d]
- Updated dependencies [bbdc011]
- Updated dependencies [225d9ff]
- Updated dependencies [e74b6aa]
- Updated dependencies [aa86b77]
- Updated dependencies [9dcddc3]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [b19b5cc]
- Updated dependencies [4bc5a0f]
- Updated dependencies [a86cb3a]
- Updated dependencies [7a843da]
- Updated dependencies [5aedc84]
- Updated dependencies [6279152]
- Updated dependencies [987525a]
- Updated dependencies [8d1a4dd]
- Updated dependencies [822b685]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [04a47db]
- Updated dependencies [fad9ac2]
- Updated dependencies [bb4b754]
- Updated dependencies [bb2e104]
- Updated dependencies [3617869]
- Updated dependencies [4052414]
- Updated dependencies [bc92d43]
- Updated dependencies [2a7549d]
- Updated dependencies [3e0b73f]
- Updated dependencies [0f34a78]
- Updated dependencies [39fecb0]
- Updated dependencies [ce7ea9b]
- Updated dependencies [11ff659]
- Updated dependencies [488d6c0]
- Updated dependencies [c983f3a]
- Updated dependencies [225d9ff]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [9b1c69e]
- Updated dependencies [d99e306]
- Updated dependencies [8eb1dd9]
- Updated dependencies [c8f265a]
- Updated dependencies [a7b3d99]
- Updated dependencies [a9010b6]
- Updated dependencies [ee3ed12]
- Updated dependencies [c582e5b]
- Updated dependencies [707f516]
- Updated dependencies [00f51e2]
- Updated dependencies [15942f9]
- Updated dependencies [58f58a1]
- Updated dependencies [e8accc7]
- Updated dependencies [98a7e31]
- Updated dependencies [cf7bf79]
- Updated dependencies [343338d]
- Updated dependencies [67db33d]
- Updated dependencies [ee3ed12]
- Updated dependencies [ccabb2c]
- Updated dependencies [cbca454]
- Updated dependencies [699866a]
- Updated dependencies [f5821b3]
- Updated dependencies [f494ffb]
- Updated dependencies [076f02d]
- Updated dependencies [8288366]
- Updated dependencies [64ecb31]
- Updated dependencies [acf1203]
- Updated dependencies [225d9ff]
- Updated dependencies [6f79526]
- Updated dependencies [6d30c13]
- Updated dependencies [e1c9f2f]
- Updated dependencies [a4f1641]
- Updated dependencies [6f0d953]
- Updated dependencies [88068a6]
- Updated dependencies [421c5fb]
- Updated dependencies [1ba42a8]
- Updated dependencies [4bf3175]
- Updated dependencies [2e58336]
- Updated dependencies [225d9ff]
- Updated dependencies [4caa719]
- Updated dependencies [e883a6c]
- Updated dependencies [8f19a6f]
- Updated dependencies [193a1dc]
- Updated dependencies [84492cc]
- Updated dependencies [aa86b77]
- Updated dependencies [0fe3bb8]
- Updated dependencies [9adcc6a]
- Updated dependencies [422716e]
- Updated dependencies [0566056]
- Updated dependencies [aa5b060]
- Updated dependencies [3f6e4d3]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [ff905b1]
- Updated dependencies [0890d0d]
- Updated dependencies [8f28e96]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [bd578b4]
- Updated dependencies [77ab6a8]
- Updated dependencies [a3ff52e]
- Updated dependencies [3d653c1]
- Updated dependencies [7ea7f88]
- Updated dependencies [14fb2da]
- Updated dependencies [99938b6]
- Updated dependencies [d430829]
- Updated dependencies [3f2c800]
- Updated dependencies [2f7db75]
- Updated dependencies [3d4f60d]
- Updated dependencies [880688c]
- Updated dependencies [eb72dc6]
- Updated dependencies [d06a557]
- Updated dependencies [6e84052]
- Updated dependencies [79f42b3]
- Updated dependencies [385daef]
- Updated dependencies [19a75fc]
- Updated dependencies [61c27a4]
- Updated dependencies [e70ded2]
- Updated dependencies [1e91092]
- Updated dependencies [b5b374b]
- Updated dependencies [c3555b2]
- Updated dependencies [7f04afd]
- Updated dependencies [7c990a9]
- Updated dependencies [98ce2db]
- Updated dependencies [e4ab01d]
- Updated dependencies [8977dbc]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [8e66cef]
- Updated dependencies [bbeaa87]
- Updated dependencies [36ae4ac]
- Updated dependencies [6e5f54a]
- Updated dependencies [9ef0c7f]
- Updated dependencies [1809980]
- Updated dependencies [7cfdece]
- Updated dependencies [eafa071]
- Updated dependencies [37b60b9]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [95cf363]
- Updated dependencies [68c7746]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [b03d7e9]
- Updated dependencies [9283d64]
- Updated dependencies [dc61c0f]
- Updated dependencies [caf5644]
- Updated dependencies [422d8f7]
- Updated dependencies [9f0d232]
- Updated dependencies [6eaeed7]
- Updated dependencies [ff773de]
- Updated dependencies [cc5958d]
- Updated dependencies [e354a1c]
- Updated dependencies [5e85706]
- Updated dependencies [2a5278d]
- Updated dependencies [bfff2ca]
- Updated dependencies [4842d2d]
- Updated dependencies [19d358a]
- Updated dependencies [36de2a3]
- Updated dependencies [d3bae78]
- Updated dependencies [edb2047]
- Updated dependencies [4e3155b]
- Updated dependencies [ac0478f]
- Updated dependencies [2c0449a]
- Updated dependencies [18b9109]
- Updated dependencies [fcf828f]
- Updated dependencies [5db9356]
- Updated dependencies [6e1e24d]
- Updated dependencies [4046de1]
- Updated dependencies [92f5f68]
- Updated dependencies [af378ce]
- Updated dependencies [0f77992]
- Updated dependencies [009f724]
- Updated dependencies [944e275]
- Updated dependencies [db3de47]
- Updated dependencies [e49b621]
- Updated dependencies [06d339c]
- Updated dependencies [e618f35]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [55dfb53]
- Updated dependencies [397b378]
- Updated dependencies [f5b0654]
  - @fourjs/scene@0.2.0
  - @fourjs/geometry@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- Initial public release, published as part of fourJS 0.1.0.

## 0.0.1

### Patch Changes

- Updated dependencies [13748d1]
  - @fourjs/scene@0.0.1
