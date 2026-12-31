[fourJS Reference](../../index.md) / [Rotations](index.md) / setQuaternionFromProperEuler

# setQuaternionFromProperEuler

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/proper-euler.ts:7`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/proper-euler.ts#L7)

**Usage**

```ts
setQuaternionFromProperEuler(out, first, middle, last, order)
```

`setQuaternionFromProperEuler(out, first, middle, last, order)` writes to `out` the rotation through three intrinsic angles whose first and last axes are the same, and returns `out`.

## Import

```ts
import { setQuaternionFromProperEuler } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { setQuaternionFromProperEuler } from 'fourJS/math';
import { setQuaternionFromProperEuler } from '@fourjs/math';
```

## Details

- The angles are in radians. They are the turns in sequence, not the angles about X, Y and Z: `first` is about the first letter of `order`, `middle` about the second letter and `last` about the third letter.
- The rotations are intrinsic: each one is about an axis of the already rotated frame. For `"ZXZ"` the result is the quaternion product Z(first) * X(middle) * Z(last).
- The components of `out` are in (x, y, z, w) order, and `w` is the scalar part. The rotation is right-handed: a positive angle is counter-clockwise when you look down the axis toward the origin.
- The result has unit length within rounding error, for finite angles.
- The function writes with one call of `out.set`, so the `onChanged` hook of `out` runs once.
- When `middle` is 0, the result depends only on `first + last`.
- For an order that uses three different axes, use `Quaternion.setFromEuler`.

### TypeScript signatures

```ts
function setQuaternionFromProperEuler(out: Quaternion, first: number, middle: number, last: number, order: ProperEulerOrder): Quaternion
```

## Examples

Additional imports for these examples

```ts
import { setQuaternionFromProperEuler, Quaternion, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Turn about Z, then about the turned X axis, and then about the new Z axis.

**In[1]:=**
```ts
const q = setQuaternionFromProperEuler(new Quaternion(), 0.3, 0.4, 0.5, 'ZXZ');
console.log(q.toArray().map((c) => c.toFixed(4)).join(' '));
const expected = new Quaternion(
  Math.sin(0.2) * Math.cos(-0.1),
  Math.sin(0.2) * Math.sin(-0.1),
  Math.cos(0.2) * Math.sin(0.4),
  Math.cos(0.2) * Math.cos(0.4),
);
assert.ok(Math.abs(q.x - expected.x) < 1e-12 && Math.abs(q.y - expected.y) < 1e-12);
assert.ok(Math.abs(q.z - expected.z) < 1e-12 && Math.abs(q.w - expected.w) < 1e-12);
```
**Out[1]=**
```text
0.1977 -0.0198 0.3817 0.9027
```

### Scope

Every proper Euler order is accepted. Each result is the product of the three axis rotations in letter order.

**In[2]:=**
```ts
const axes = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, 1) };
const angles = [0.3, 0.4, 0.5];
const results = ['XYX', 'XZX', 'YXY', 'YZY', 'ZXZ', 'ZYZ'].map((order) => {
  const product = new Quaternion();
  [...order].forEach((letter, i) => {
    product.multiply(new Quaternion().setFromAxisAngle(axes[letter], angles[i]));
  });
  const q = setQuaternionFromProperEuler(new Quaternion(), ...angles, order);
  const difference = Math.max(...q.toArray().map((c, i) => Math.abs(c - product.toArray()[i])));
  return order + ' ' + (difference < 1e-12);
});
console.log(results.join('\n'));
assert.equal(results.every((line) => line.endsWith('true')), true);
assert.equal(results.length, 6);
```
**Out[2]=**
```text
XYX true
XZX true
YXY true
YZY true
ZXZ true
ZYZ true
```

Reuse one quaternion. The function returns the same object, and the hook runs once.

**In[3]:=**
```ts
const out = new Quaternion();
let calls = 0;
out.onChanged = () => {
  calls += 1;
};
const same = setQuaternionFromProperEuler(out, 1, 0.2, 0.1, 'YXY') === out;
console.log(same, calls);
assert.equal(same, true);
assert.equal(calls, 1);
```
**Out[3]=**
```text
true 1
```

### Properties and Relations

A quarter turn as the middle angle of `"ZXZ"` is about +X. The result is `(sin(π/4), 0, 0, cos(π/4))` in (x, y, z, w) order, and it takes +Y to +Z.

**In[4]:=**
```ts
const q = setQuaternionFromProperEuler(new Quaternion(), 0, Math.PI / 2, 0, 'ZXZ');
const turned = new Vector3(0, 1, 0).applyQuaternion(q);
console.log(q.toArray().map((c) => c.toFixed(4)).join(' '));
assert.ok(Math.abs(q.x - Math.sin(Math.PI / 4)) < 1e-12 && Math.abs(q.w - Math.cos(Math.PI / 4)) < 1e-12);
assert.ok(q.y === 0 && q.z === 0);
assert.ok(turned.equalsApprox(new Vector3(0, 0, 1)));
```
**Out[4]=**
```text
0.7071 0.0000 0.0000 0.7071
```

When the middle angle is 0, only the sum of the outer angles has an effect.

**In[5]:=**
```ts
const a = setQuaternionFromProperEuler(new Quaternion(), 0.7, 0, 0.1, 'ZYZ');
const b = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.8);
const same = a.equalsApprox(b, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[5]=**
```text
true
```

### Possible Issues

The angles are not unique. `(first + π, -middle, last - π)` is the same rotation.

**In[6]:=**
```ts
const a = setQuaternionFromProperEuler(new Quaternion(), 0.3, 0.4, 0.5, 'ZXZ');
const b = setQuaternionFromProperEuler(new Quaternion(), 0.3 + Math.PI, -0.4, 0.5 - Math.PI, 'ZXZ');
const same = a.equalsApprox(b, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[6]=**
```text
true
```

The order is not checked at run time. For a string that is not a proper Euler order, the function returns `undefined` and does not change `out`.

**In[7]:=**
```ts
const out = new Quaternion(1, 0, 0, 0);
const result = setQuaternionFromProperEuler(out, 0.3, 0.4, 0.5, 'XYZ');
console.log(result, out.toArray());
assert.equal(result, undefined);
assert.deepEqual(out.toArray(), [1, 0, 0, 0]);
```
**Out[7]=**
```text
undefined [1,0,0,0]
```

## See Also

[`ProperEulerOrder`](ProperEulerOrder.md) · [`Quaternion`](Quaternion.md) · [`Euler`](Euler.md) · [`EulerOrder`](EulerOrder.md)

## Reference

- [Public API index](../../../API.md)
- [Rotations category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/proper-euler.ts#L7`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/proper-euler.ts#L7)

<!-- END GENERATED -->
