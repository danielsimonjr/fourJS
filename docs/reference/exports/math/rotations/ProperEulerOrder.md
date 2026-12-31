[fourJS Reference](../../index.md) / [Rotations](index.md) / ProperEulerOrder

# ProperEulerOrder

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/proper-euler.ts:4`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/proper-euler.ts#L4)

**Usage**

```ts
"XYX" | "XZX" | "YXY" | "YZY" | "ZXZ" | "ZYZ"
```

`ProperEulerOrder` is the string union of the six intrinsic rotation sequences whose first and last axes are the same.

## Import

```ts
import type { ProperEulerOrder } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { ProperEulerOrder } from 'fourJS/math';
import type { ProperEulerOrder } from '@fourjs/math';
```

## Details

- `setQuaternionFromProperEuler` takes the value as its last argument. Its three angles, in radians, apply to the three letters in sequence.
- The rotations are intrinsic: each one is about an axis of the already rotated frame. For `"ZXZ"` the rotation is the quaternion product Z * X * Z.
- In terms of fixed axes, the last letter applies to a vector first.
- The rotation is right-handed, and the quaternion components are in (x, y, z, w) order.
- The orders that use three different axes, such as `"XYZ"`, are in the separate type `EulerOrder`.
- The type exists only at compile time. `setQuaternionFromProperEuler` does not throw for another string.

### TypeScript signatures

```ts
type ProperEulerOrder = "XYX" | "XZX" | "YXY" | "YZY" | "ZXZ" | "ZYZ";
```

## Examples

Additional imports for these examples

```ts
import { setQuaternionFromProperEuler, Quaternion, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

The same three angles give a different rotation for each order. The components are in (x, y, z, w) order.

**In[1]:=**
```ts
const rows = ['XYX', 'XZX', 'YXY', 'YZY', 'ZXZ', 'ZYZ'].map((order) => {
  const q = setQuaternionFromProperEuler(new Quaternion(), 0.3, 0.4, 0.5, order);
  return order + ' ' + q.toArray().map((c) => c.toFixed(4)).join(' ');
});
console.log(rows.join('\n'));
assert.equal(new Set(rows.map((row) => row.slice(4))).size, 6);
assert.deepEqual(rows, ['XYX 0.3817 0.1977 -0.0198 0.9027', 'XZX 0.3817 0.0198 0.1977 0.9027', 'YXY 0.1977 0.3817 0.0198 0.9027', 'YZY -0.0198 0.3817 0.1977 0.9027', 'ZXZ 0.1977 -0.0198 0.3817 0.9027', 'ZYZ 0.0198 0.1977 0.3817 0.9027']);
```
**Out[1]=**
```text
XYX 0.3817 0.1977 -0.0198 0.9027
XZX 0.3817 0.0198 0.1977 0.9027
YXY 0.1977 0.3817 0.0198 0.9027
YZY -0.0198 0.3817 0.1977 0.9027
ZXZ 0.1977 -0.0198 0.3817 0.9027
ZYZ 0.0198 0.1977 0.3817 0.9027
```

### Scope

The second letter is the axis of the middle angle. A positive quarter turn is right-handed.

**In[2]:=**
```ts
const quarter = Math.PI / 2;
const aboutX = setQuaternionFromProperEuler(new Quaternion(), 0, quarter, 0, 'ZXZ');
const aboutY = setQuaternionFromProperEuler(new Quaternion(), 0, quarter, 0, 'ZYZ');
const up = new Vector3(0, 0, 1).applyQuaternion(aboutX);
const side = new Vector3(0, 0, 1).applyQuaternion(aboutY);
const text = [up, side].map((v) => v.toArray().map((c) => Math.round(c) + 0).join(' ')).join(' | ');
console.log(text);
assert.equal(text, '0 -1 0 | 1 0 0');
```
**Out[2]=**
```text
0 -1 0 | 1 0 0
```

### Properties and Relations

The order is the order of the factors in the quaternion product.

**In[3]:=**
```ts
const z = (angle) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle);
const x = (angle) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle);
const product = z(0.3).multiply(x(0.4)).multiply(z(0.5));
const q = setQuaternionFromProperEuler(new Quaternion(), 0.3, 0.4, 0.5, 'ZXZ');
const same = q.equalsApprox(product, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[3]=**
```text
true
```

### Possible Issues

An `EulerOrder` such as `"XYZ"` is not a `ProperEulerOrder`. TypeScript rejects it, but at run time the function returns `undefined`.

**In[4]:=**
```ts
const result = setQuaternionFromProperEuler(new Quaternion(), 0.3, 0.4, 0.5, 'XYZ');
console.log(result);
assert.equal(result, undefined);
```
**Out[4]=**
```text
undefined
```

## See Also

[`setQuaternionFromProperEuler`](setQuaternionFromProperEuler.md) · [`EulerOrder`](EulerOrder.md) · [`Euler`](Euler.md) · [`Quaternion`](Quaternion.md)

## Reference

- [Public API index](../../../API.md)
- [Rotations category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/proper-euler.ts#L4`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/proper-euler.ts#L4)

<!-- END GENERATED -->
