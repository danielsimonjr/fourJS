[fourJS Reference](../../index.md) / [Rotations](index.md) / Euler

# Euler

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/euler.ts:18`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/euler.ts#L18)

**Usage**

```ts
new Euler(x = 0, y = 0, z = 0, order = "XYZ")
```

`Euler` is a mutable set of three intrinsic rotation angles, `x`, `y` and `z`, in radians, with the axis order in which they apply.

## Import

```ts
import { Euler } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Euler } from 'fourJS/math';
import { Euler } from '@fourjs/math';
```

## Details

- The rotations are intrinsic: each one is about an axis of the already rotated frame, in the order of the letters in `order`. For `"XYZ"` the rotation is the quaternion product X * Y * Z.
- `x` is always the angle about X, `y` about Y and `z` about Z. `order` changes only the sequence.
- The world is right-handed with +Y up. A positive angle is counter-clockwise when you look down the axis toward the origin.
- `Euler` does not store a quaternion. `Quaternion.setFromEuler(euler)` converts it, and the components of the result are in (x, y, z, w) order.
- `setFromRotationMatrix(m, order)` reads a pure rotation from the upper-left 3x3 part. `setFromQuaternion(q, order)` reads a unit quaternion. Both give a middle angle from -π/2 to π/2 and outer angles from -π to π.
- At gimbal lock, when the absolute sine of the middle angle is 0.9999999 or more, these methods set the last angle to 0. Near gimbal lock this can change the orientation by up to about 0.001 rad.
- `reorder(order)` changes the order and the angles, and keeps the orientation within rounding error, except near gimbal lock. It discards whole revolutions.
- The methods that take an optional order keep the current order when you omit it.
- `equals` compares the angles and the order exactly. It does not compare orientations.
- The class has no `onChanged` hook.

### TypeScript signatures

```ts
class Euler
new Euler(x?: number, y?: number, z?: number, order?: EulerOrder): Euler
```

## Public Members

<a id="member-x"></a>
- `x: number` — The angle about the X axis in radians. The constructor defaults it to 0.
<a id="member-y"></a>
- `y: number` — The angle about the Y axis in radians. The constructor defaults it to 0.
<a id="member-z"></a>
- `z: number` — The angle about the Z axis in radians. The constructor defaults it to 0.
<a id="member-order"></a>
- `order: EulerOrder` — The intrinsic axis order. The constructor defaults it to `"XYZ"`. A direct write changes the orientation; `reorder` keeps it.
<a id="member-set"></a>
- `set(x: number, y: number, z: number, order?: EulerOrder): Euler` — Sets the three angles. Without the fourth argument the order does not change.
<a id="member-copy"></a>
- `copy(other: Euler): Euler` — Copies the angles and the order.
<a id="member-clone"></a>
- `clone(): Euler` — Returns a new object with the same angles and order, made with the constructor of the receiver.
<a id="member-equals"></a>
- `equals(other: Euler): boolean` — Returns true when the three angles and the order are exactly equal.
<a id="member-setfromrotationmatrix"></a>
- `setFromRotationMatrix(matrix: Matrix4, order?: EulerOrder): Euler` — Reads the angles from the pure rotation in the upper-left 3x3 part of a matrix. At gimbal lock the last angle is 0.
<a id="member-setfromquaternion"></a>
- `setFromQuaternion(q: Quaternion, order?: EulerOrder): Euler` — Reads the angles from a unit quaternion.
<a id="member-reorder"></a>
- `reorder(order: EulerOrder): Euler` — Changes the order and calculates new angles for the same orientation, except near gimbal lock. Whole revolutions are lost.
<a id="member-setfromvector3"></a>
- `setFromVector3(v: Vector3, order?: EulerOrder): Euler` — Reads the three angles from the components of a vector.
<a id="member-fromarray"></a>
- `fromArray(input: readonly [number, number, number, EulerOrder?]): Euler` — Reads `[x, y, z, order]`. Without the fourth element the order does not change.
<a id="member-toarray"></a>
- `toArray(): [number, number, number, EulerOrder]` — Writes `x`, `y`, `z` and `order` to an array at `offset`, or to a new array, and returns that array.

## Examples

Additional imports for these examples

```ts
import { Euler, Quaternion, Vector3, Matrix4 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Turn the forward direction -Z by a heading about +Y and then a pitch about the turned X axis.

**In[1]:=**
```ts
const euler = new Euler(Math.PI / 6, Math.PI / 2, 0, 'YXZ');
const q = new Quaternion().setFromEuler(euler);
const forward = new Vector3(0, 0, -1).applyQuaternion(q);
console.log(forward.x.toFixed(3), forward.y.toFixed(3));
assert.ok(forward.equalsApprox(new Vector3(-Math.cos(Math.PI / 6), 0.5, 0)));
assert.equal(forward.x.toFixed(3), '-0.866');
```
**Out[1]=**
```text
-0.866 0.500
```

Read the angles of a quaternion.

**In[2]:=**
```ts
const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 3);
const euler = new Euler().setFromQuaternion(q);
const degrees = [euler.x, euler.y, euler.z].map((r) => Math.round((r * 180) / Math.PI) + 0);
console.log(degrees, euler.order);
assert.deepEqual(degrees, [0, 60, 0]);
assert.equal(euler.order, 'XYZ');
```
**Out[2]=**
```text
[0,60,0] XYZ
```

### Scope

Read the angles of a rotation matrix in a selected order.

**In[3]:=**
```ts
const m = new Matrix4().makeRotationFromEuler({ x: 0.1, y: 0.2, z: 0.3, order: 'ZYX' });
const euler = new Euler().setFromRotationMatrix(m, 'ZYX');
console.log(euler.x.toFixed(3), euler.y.toFixed(3), euler.z.toFixed(3), euler.order);
assert.ok(Math.abs(euler.x - 0.1) < 1e-12 && Math.abs(euler.y - 0.2) < 1e-12 && Math.abs(euler.z - 0.3) < 1e-12);
assert.equal(euler.order, 'ZYX');
```
**Out[3]=**
```text
0.100 0.200 0.300 ZYX
```

Convert to an array and back. Without the fourth element the order does not change.

**In[4]:=**
```ts
const values = new Euler(0.1, 0.2, 0.3, 'ZXY').toArray();
const copy = new Euler().fromArray(values);
const kept = new Euler(0, 0, 0, 'YXZ').fromArray([1, 2, 3]);
console.log(values, copy.order, kept.order);
assert.deepEqual(values, [0.1, 0.2, 0.3, 'ZXY']);
assert.equal(copy.order, 'ZXY');
assert.equal(kept.order, 'YXZ');
```
**Out[4]=**
```text
[0.1,0.2,0.3,"ZXY"] ZXY YXZ
```

### Properties and Relations

The order of the letters is the order of the factors in the quaternion product.

**In[5]:=**
```ts
const x = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.3);
const y = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
const z = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.5);
const product = x.clone().multiply(y).multiply(z);
const converted = new Quaternion().setFromEuler(new Euler(0.3, 0.4, 0.5, 'XYZ'));
const same = converted.equalsApprox(product, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[5]=**
```text
true
```

A quarter turn about +X is the quaternion `(sin(π/4), 0, 0, cos(π/4))` in (x, y, z, w) order, and it takes +Y to +Z.

**In[6]:=**
```ts
const q = new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0));
const turned = new Vector3(0, 1, 0).applyQuaternion(q);
console.log(q.toArray().map((c) => c.toFixed(4)).join(' '));
assert.ok(Math.abs(q.x - Math.sin(Math.PI / 4)) < 1e-12 && Math.abs(q.w - Math.cos(Math.PI / 4)) < 1e-12);
assert.ok(q.y === 0 && q.z === 0);
assert.ok(turned.equalsApprox(new Vector3(0, 0, 1)));
```
**Out[6]=**
```text
0.7071 0.0000 0.0000 0.7071
```

`reorder` changes the angles but not the orientation.

**In[7]:=**
```ts
const a = new Euler(0.3, 0.4, 0.5, 'XYZ');
const b = a.clone().reorder('ZYX');
const same = new Quaternion().setFromEuler(a).equalsApprox(new Quaternion().setFromEuler(b), 1e-12);
console.log(b.x.toFixed(3), b.y.toFixed(3), b.z.toFixed(3), same);
assert.equal(same, true);
assert.deepEqual([b.x, b.y, b.z].map((v) => v.toFixed(3)), ['0.462', '0.186', '0.605']);
assert.ok(Math.abs(b.x - a.x) > 0.1);
```
**Out[7]=**
```text
0.462 0.186 0.605 true
```

### Possible Issues

At gimbal lock the last angle becomes 0 and the first angle takes the full turn. The orientation is the same, but the angles are different.

**In[8]:=**
```ts
const input = new Euler(0.3, Math.PI / 2, 0.4, 'XYZ');
const q = new Quaternion().setFromEuler(input);
const output = new Euler().setFromQuaternion(q);
const same = new Quaternion().setFromEuler(output).equalsApprox(q);
console.log(output.x.toFixed(3), output.z, same);
assert.ok(Math.abs(output.x - 0.7) < 1e-6);
assert.equal(output.z, 0);
assert.equal(same, true);
```
**Out[8]=**
```text
0.700 0 true
```

`equals` compares numbers, not orientations. Two sets of angles can describe the same rotation.

**In[9]:=**
```ts
const a = new Euler(0, 0, 0);
const b = new Euler(2 * Math.PI, 0, 0);
const equal = a.equals(b);
const sameRotation = new Quaternion().setFromEuler(a).equalsApprox(new Quaternion().setFromEuler(b));
console.log(equal, sameRotation);
assert.equal(equal, false);
assert.equal(sameRotation, true);
```
**Out[9]=**
```text
false true
```

`reorder` and the read methods do not keep whole revolutions.

**In[10]:=**
```ts
const euler = new Euler(0, 0, 2 * Math.PI + 0.5).reorder('ZYX');
console.log(euler.z.toFixed(3));
assert.ok(Math.abs(euler.z - 0.5) < 1e-9);
```
**Out[10]=**
```text
0.500
```

A write to `order` keeps the angles, so the orientation changes. Use `reorder` to keep the orientation.

**In[11]:=**
```ts
const euler = new Euler(0.3, 0.4, 0.5, 'XYZ');
const before = new Quaternion().setFromEuler(euler);
euler.order = 'ZYX';
const same = new Quaternion().setFromEuler(euler).equalsApprox(before);
console.log(same);
assert.equal(same, false);
```
**Out[11]=**
```text
false
```

## See Also

[`EulerOrder`](EulerOrder.md) · [`Quaternion`](Quaternion.md) · [`Matrix4`](../matrices/Matrix4.md) · [`setQuaternionFromProperEuler`](setQuaternionFromProperEuler.md) · [`ProperEulerOrder`](ProperEulerOrder.md)

## Reference

- [Public API index](../../../API.md)
- [Rotations category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/euler.ts#L18`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/euler.ts#L18)

<!-- END GENERATED -->
