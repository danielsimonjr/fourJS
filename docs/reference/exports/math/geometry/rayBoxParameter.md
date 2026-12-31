[fourJS Reference](../../index.md) / [Geometry](index.md) / rayBoxParameter

# rayBoxParameter

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/ray-box.ts:10`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/ray-box.ts#L10)

**Usage**

```ts
rayBoxParameter(origin, direction, min, max, surface = false)
```

`rayBoxParameter(origin, direction, min, max, surface?)` returns the parameter `t` at which the ray `origin + t * direction` first meets an axis-aligned box, or -1 when it misses.

## Import

```ts
import { rayBoxParameter } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { rayBoxParameter } from 'fourJS/math';
import { rayBoxParameter } from '@fourjs/math';
```

## Details

- `min` and `max` are the corners of the box, in the same coordinate space as the ray. The faces are part of the box.
- `t` counts lengths of `direction`, so it is a distance only for a unit direction. The direction does not need unit length.
- When the origin is inside the box, the result is 0. When `surface` is true, the result is the parameter of the exit point.
- Only the forward half-line counts. A box behind the origin gives -1.
- A box with `min` larger than `max` on an axis, or with a `NaN` corner, gives -1.
- With a zero direction, an origin inside the box gives 0, or -1 when `surface` is true.
- The function does not change its arguments and does not write a hit point. Use `Ray.at` with the result, or use `Ray.intersectBox`.

### TypeScript signatures

```ts
function rayBoxParameter(origin: Vector3, direction: Vector3, min: Vector3, max: Vector3, surface?: boolean): number
```

## Examples

Additional imports for these examples

```ts
import { rayBoxParameter, Vector3, Box3, Ray } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Find where a ray enters a box.

**In[1]:=**
```ts
const [min, max] = [new Vector3(-1, -1, -1), new Vector3(1, 1, 1)];
const t = rayBoxParameter(new Vector3(-5, 0, 0), new Vector3(1, 0, 0), min, max);
console.log(t);
assert.equal(t, 4);
```
**Out[1]=**
```text
4
```

A miss gives -1. This includes a box behind the origin.

**In[2]:=**
```ts
const [min, max] = [new Vector3(-1, -1, -1), new Vector3(1, 1, 1)];
const beside = rayBoxParameter(new Vector3(-5, 3, 0), new Vector3(1, 0, 0), min, max);
const behind = rayBoxParameter(new Vector3(5, 0, 0), new Vector3(1, 0, 0), min, max);
console.log(beside, behind);
assert.equal(beside, -1);
assert.equal(behind, -1);
```
**Out[2]=**
```text
-1 -1
```

### Scope

From inside the box, `surface` selects between the origin and the exit point.

**In[3]:=**
```ts
const [min, max] = [new Vector3(-1, -1, -1), new Vector3(1, 1, 1)];
const [origin, direction] = [new Vector3(0, 0, 0), new Vector3(1, 0, 0)];
const solid = rayBoxParameter(origin, direction, min, max);
const surface = rayBoxParameter(origin, direction, min, max, true);
console.log(solid, surface);
assert.equal(solid, 0);
assert.equal(surface, 1);
```
**Out[3]=**
```text
0 1
```

The result counts lengths of the direction vector.

**In[4]:=**
```ts
const [min, max] = [new Vector3(-1, -1, -1), new Vector3(1, 1, 1)];
const origin = new Vector3(-5, 0, 0);
const results = [1, 2, 4].map((s) => rayBoxParameter(origin, new Vector3(s, 0, 0), min, max));
console.log(results);
assert.deepEqual(results, [4, 2, 1]);
```
**Out[4]=**
```text
[4,2,1]
```

### Properties and Relations

`Ray.intersectBox` gives the point at the same parameter with `surface` set to true.

**In[5]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const ray = new Ray(new Vector3(-3, -2, 0), new Vector3(1, 1, 0));
const t = rayBoxParameter(ray.origin, ray.direction, box.min, box.max, true);
const same = ray.at(t, new Vector3()).equals(ray.intersectBox(box, new Vector3()));
console.log(t, same);
assert.equal(t, 2);
assert.equal(same, true);
```
**Out[5]=**
```text
2 true
```

### Possible Issues

An origin inside the box gives 0, which is a hit. Compare the result with 0; do not use it as a boolean.

**In[6]:=**
```ts
const [min, max] = [new Vector3(-1, -1, -1), new Vector3(1, 1, 1)];
const t = rayBoxParameter(new Vector3(0, 0, 0), new Vector3(0, 1, 0), min, max);
const wrong = Boolean(t);
const right = t >= 0;
console.log(wrong, right);
assert.equal(wrong, false);
assert.equal(right, true);
```
**Out[6]=**
```text
false true
```

The two corners must be in order. If you exchange them, the box is empty and every ray misses.

**In[7]:=**
```ts
const [min, max] = [new Vector3(-1, -1, -1), new Vector3(1, 1, 1)];
const t = rayBoxParameter(new Vector3(-5, 0, 0), new Vector3(1, 0, 0), max, min);
console.log(t);
assert.equal(t, -1);
```
**Out[7]=**
```text
-1
```

## See Also

[`Ray`](Ray.md) · [`Box3`](Box3.md) · [`OBB`](OBB.md) · [`rayTriangleParameter`](rayTriangleParameter.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/ray-box.ts#L10`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/ray-box.ts#L10)

<!-- END GENERATED -->
