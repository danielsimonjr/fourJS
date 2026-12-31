[fourJS Reference](../../index.md) / [Rotations](index.md) / EulerOrder

# EulerOrder

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/quaternion.ts:6`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/quaternion.ts#L6)

**Usage**

```ts
"XYZ" | "YXZ" | "ZXY" | "ZYX" | "YZX" | "XZY"
```

`EulerOrder` is the string union of the six orders in which three intrinsic Euler rotations about the X, Y and Z axes can be combined.

## Import

```ts
import type { EulerOrder } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { EulerOrder } from 'fourJS/math';
import type { EulerOrder } from '@fourjs/math';
```

## Details

- The rotations are intrinsic: each one is about an axis of the already rotated frame, in the order in which the letters appear. For `"XYZ"` the rotation is the quaternion product X * Y * Z.
- In terms of fixed axes, the last letter applies to a vector first. For `"XYZ"` a vector rotates about Z, then Y, then X.
- `Quaternion.setFromEuler` and `Matrix4.makeRotationFromEuler` read the order from the `order` field of their argument. The angles are in radians.
- Each order uses every axis exactly once. Orders that repeat an axis, such as ZXZ, are not part of this type.
- The type exists only at compile time. `setFromEuler` finds the positions of the uppercase letters X, Y and Z in the string and does not validate it.
- `setFromEuler` writes quaternion components in (x, y, z, w) order, not (w, x, y, z). The world is right-handed with +Y up, and a positive angle is counter-clockwise when you look down its axis toward the origin.

### TypeScript signatures

```ts
type EulerOrder = "XYZ" | "YXZ" | "ZXY" | "ZYX" | "YZX" | "XZY";
```

## Examples

Additional imports for these examples

```ts
import { Quaternion, Vector3, Matrix4 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

The same three angles give a different rotation for each order.

**In[1]:=**
```ts
for (const order of ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY']) {
  const q = new Quaternion().setFromEuler({ x: 0.3, y: 0.4, z: 0.5, order });
  console.log(order, q.toArray().map((c) => c.toFixed(4)).join(' '));
}
const rows = [];
for (const order of ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY']) {
  const q = new Quaternion().setFromEuler({ x: 0.3, y: 0.4, z: 0.5, order });
  rows.push(q.toArray().map((c) => c.toFixed(4)).join(' '));
}
assert.deepEqual(rows, ['0.1905 0.1541 0.2685 0.9316', '0.1905 0.1541 0.2110 0.9463', '0.0933 0.2266 0.2685 0.9316', '0.0933 0.2266 0.2110 0.9463', '0.1905 0.2266 0.2110 0.9316', '0.0933 0.1541 0.2685 0.9463']);
assert.equal(new Set(rows).size, 6);
```
**Out[1]=**
```text
XYZ 0.1905 0.1541 0.2685 0.9316
YXZ 0.1905 0.1541 0.2110 0.9463
ZXY 0.0933 0.2266 0.2685 0.9316
ZYX 0.0933 0.2266 0.2110 0.9463
YZX 0.1905 0.2266 0.2110 0.9316
XZY 0.0933 0.1541 0.2685 0.9463
```

### Scope

Use `"YXZ"` for a heading about +Y and then a pitch about the turned X axis.

**In[2]:=**
```ts
const heading = Math.PI / 2;
const pitch = Math.PI / 6;
const q = new Quaternion().setFromEuler({ x: pitch, y: heading, z: 0, order: 'YXZ' });
const forward = new Vector3(0, 0, -1).applyQuaternion(q);
console.log(forward.x.toFixed(3), forward.y.toFixed(3));
assert.equal(forward.x.toFixed(3), "-0.866");
assert.equal(forward.y.toFixed(3), "0.500");
assert.ok(Math.abs(forward.z) < 1e-6);
```
**Out[2]=**
```text
-0.866 0.500
```

`Matrix4.makeRotationFromEuler` takes the same argument.

**In[3]:=**
```ts
const euler = { x: 0.3, y: 0.4, z: 0.5, order: 'ZYX' };
const a = new Matrix4().makeRotationFromEuler(euler);
const b = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(euler));
console.log(a.equals(b));
assert.ok(a.equals(b));
```
**Out[3]=**
```text
true
```

### Properties and Relations

The order is the order of the factors in the quaternion product.

**In[4]:=**
```ts
const axis = {
  X: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.3),
  Y: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.4),
  Z: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.5),
};
for (const order of ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY']) {
  const product = new Quaternion();
  for (const letter of order) product.multiply(axis[letter]);
  const q = new Quaternion().setFromEuler({ x: 0.3, y: 0.4, z: 0.5, order });
  console.log(order, product.equalsApprox(q, 1e-12));
}
for (const order of ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY']) {
  const product = new Quaternion();
  for (const letter of order) product.multiply(axis[letter]);
  assert.ok(product.equalsApprox(new Quaternion().setFromEuler({ x: 0.3, y: 0.4, z: 0.5, order }), 1e-12));
}
```
**Out[4]=**
```text
XYZ true
YXZ true
ZXY true
ZYX true
YZX true
XZY true
```

The order has no effect when only one angle is not zero.

**In[5]:=**
```ts
const a = new Quaternion().setFromEuler({ x: 0, y: 0.4, z: 0, order: 'XYZ' });
const b = new Quaternion().setFromEuler({ x: 0, y: 0.4, z: 0, order: 'ZYX' });
console.log(a.equalsApprox(b));
assert.ok(a.equalsApprox(b));
```
**Out[5]=**
```text
true
```

A positive quarter turn about +X takes +Y to +Z, and the result is `(sin(π/4), 0, 0, cos(π/4))` in (x, y, z, w) order.

**In[6]:=**
```ts
const q = new Quaternion().setFromEuler({ x: Math.PI / 2, y: 0, z: 0, order: 'XYZ' });
console.log(q.toArray().map((c) => c.toFixed(4)).join(' '));
assert.ok(Math.abs(q.x - Math.sin(Math.PI / 4)) < 1e-6 && Math.abs(q.w - Math.cos(Math.PI / 4)) < 1e-6);
assert.ok(Math.abs(q.y) < 1e-6 && Math.abs(q.z) < 1e-6);
assert.ok(new Vector3(0, 1, 0).applyQuaternion(q).equalsApprox(new Vector3(0, 0, 1)));
```
**Out[6]=**
```text
0.7071 0.0000 0.0000 0.7071
```

### Possible Issues

The string is case-sensitive and is not checked. A lowercase order gives a different rotation without an error.

**In[7]:=**
```ts
const angles = { x: 0.3, y: 0.4, z: 0.5 };
const upper = new Quaternion().setFromEuler({ ...angles, order: 'XYZ' });
const lower = new Quaternion().setFromEuler({ ...angles, order: 'xyz' });
console.log(lower.equalsApprox(upper), lower.angleTo(upper).toFixed(3));
assert.equal(lower.equalsApprox(upper), false);
assert.equal(lower.angleTo(upper).toFixed(3), "0.523");
```
**Out[7]=**
```text
false 0.523
```

`setFromEuler` has no default order. An object without the `order` field throws a `TypeError`.

**In[8]:=**
```ts
try {
  new Quaternion().setFromEuler({ x: 0.3, y: 0, z: 0 });
} catch (e) {
  console.log(e.name);
}
assert.throws(() => new Quaternion().setFromEuler({ x: 0.3, y: 0, z: 0 }), { name: 'TypeError' });
```
**Out[8]=**
```text
TypeError
```

## See Also

[`Quaternion`](Quaternion.md) · [`Matrix4`](../matrices/Matrix4.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Rotations category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/quaternion.ts#L6`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/quaternion.ts#L6)

<!-- END GENERATED -->
