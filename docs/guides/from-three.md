# Moving a Three.js scene to fourJS

Start with a parent and a child. Move the parent three units along X, rotate it a quarter turn about Z and put the child two units along its local X axis. The child should end up at **(3, 2, 0)** in world space. Both examples run without a canvas.

| Operation            | Three.js r187               | fourJS                             |
| -------------------- | --------------------------- | ---------------------------------- |
| Attach a child       | `root.add(tip)`             | `root.add(tip)`                    |
| Turn the parent      | `root.rotateZ(angle)`       | `rotateNodeOnAxis(root, z, angle)` |
| Query world position | `tip.getWorldPosition(out)` | `getNodeWorldPosition(tip, out)`   |

## Three.js

```js
import { Group, Vector3 } from "three";

const root = new Group();
const tip = new Group();
root.add(tip);
root.position.set(3, 0, 0);
root.rotateZ(Math.PI / 2);
tip.position.set(2, 0, 0);
const out = tip.getWorldPosition(new Vector3());
console.log(out.x, out.y, out.z);
```

## fourJS

Use these names in the workspace. For an installed build exposing these helpers, import the corresponding packages from `@danielsimonjr/fourjs-scene` and `@danielsimonjr/fourjs-math`.

```js
import { Group, getNodeWorldPosition, rotateNodeOnAxis } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";

const root = new Group();
const tip = new Group();
root.add(tip);
root.position.set(3, 0, 0);
rotateNodeOnAxis(root, new Vector3(0, 0, 1), Math.PI / 2);
tip.position.set(2, 0, 0);
const out = getNodeWorldPosition(tip, new Vector3());
console.log(out.x, out.y, out.z);
```

The query resolves ancestor transforms before writing into the destination vector. Reuse that vector for repeated queries. Floating-point rotation can leave a small error, so [the comparison](../../packages/scene/tests/migration-guide.test.mjs) checks each component with a tolerance.

When porting a camera rig, check the forward direction. Native nodes aim along local −Z. Three.js uses +Z for ordinary objects and −Z for cameras and lights. See the [Object3D operation map](three-object3d-functions.md) and [camera operations](three-camera-functions.md). For motion driven by clips, move from a manual rotation update to [clip playback](three-animation-clips.md) and give one system control of the transform at a time.
