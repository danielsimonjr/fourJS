[fourJS Reference](../../index.md) / [Vectors](index.md) / Vector4

# Vector4

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/vector4.ts:26`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/vector4.ts#L26)

**Usage**

```ts
new Vector4(x = 0, y = 0, z = 0, w = 0)
```

`Vector4` is a mutable vector with the numeric fields `x`, `y`, `z` and `w`, used for homogeneous coordinates, plane equations, RGBA channels and axis-angle rotations.

## Import

```ts
import { Vector4 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Vector4 } from 'fourJS/math';
import { Vector4 } from '@fourjs/math';
```

## Details

- All four components take part in every operation. For example, `scale`, `add`, `dot`, `length` and `normalize` include `w`.
- A method that produces a vector writes into the receiver and returns it. `clone()` is the only method that constructs another vector; it uses the constructor of the receiver.
- `w` defaults to 0 in the constructor. `copy(v)` sets `w` to 1 when `v` has no `w`, so a copied `Vector3` becomes a homogeneous point.
- `applyMatrix4(m)` multiplies the full column vector by the matrix. It does not divide by `w`.
- `setFromMatrixPosition(m)` copies the fourth column of the matrix, including its last element.
- `setAxisAngleFromQuaternion(q)` reads a unit quaternion with components in (x, y, z, w) order. It writes the unit rotation axis to `x`, `y`, `z` and the angle in radians, from 0 to 2π, to `w`. A quaternion with a zero vector part gives the axis `(1, 0, 0)`.
- `setAxisAngleFromRotationMatrix(m)` reads a pure rotation from the upper-left 3x3 part and gives an angle of at most π.
- The rotation is right-handed: a positive angle is counter-clockwise when you look down the axis toward the origin.
- `width` and `height` read and write `z` and `w`. In `Vector2` they are `x` and `y`.
- `normalize()` leaves a zero vector at zero. It does not always give a unit vector. The test uses the squared length, so a component of about 1.34e154 or more overflows and every finite component becomes 0, and a vector with all components below about 1.57e-162 is left unchanged.
- `equalsApprox(v, epsilon = 1e-6)` compares each component with an absolute tolerance. `equals` compares exactly.
- `getComponent` and `setComponent` throw `Error: index is out of range: <index>` for an index other than 0, 1, 2 or 3.
- Mutating methods call the optional `onChanged` hook after they write. A direct field write does not call it, and `copy` and `clone` do not copy it.

### TypeScript signatures

```ts
class Vector4
new Vector4(x?: number, y?: number, z?: number, w?: number): Vector4
```

## Public Members

<a id="member-isvector4"></a>
- `isVector4: true` — Always `true`. Identifies a four-component vector.
<a id="member-x"></a>
- `x: number` — The X component. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-y"></a>
- `y: number` — The Y component. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-z"></a>
- `z: number` — The Z component. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-w"></a>
- `w: number` — The W component. The constructor defaults it to 0, not 1. A direct write does not call `onChanged`.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional hook that mutating methods call after they write. `copy` and `clone` do not copy it.
<a id="member-set"></a>
- `set(x: number, y: number, z: number, w: number): Vector4` — Sets all four components.
<a id="member-copy"></a>
- `copy(v: { x: number; y: number; z: number; w?: number; }): Vector4` — Copies the components of `v`. When `v` has no `w`, `w` becomes 1.
<a id="member-clone"></a>
- `clone(): Vector4` — Returns a new vector with the same components and no hook, made with the constructor of the receiver.
<a id="member-add"></a>
- `add(v: Vector4): Vector4` — Adds `v` component by component.
<a id="member-sub"></a>
- `sub(v: Vector4): Vector4` — Subtracts `v` component by component.
<a id="member-scale"></a>
- `scale(s: number): Vector4` — Multiplies every component, including `w`, by the number `s`.
<a id="member-multiplyscalar"></a>
- `multiplyScalar(s: number): Vector4` — Same operation as `scale`.
<a id="member-dividescalar"></a>
- `divideScalar(s: number): Vector4` — Multiplies every component by `1 / s`. A divisor of 0 does not throw.
<a id="member-dot"></a>
- `dot(v: Vector4): number` — Returns the dot product with `v`, including the product of the `w` components.
<a id="member-lengthsq"></a>
- `lengthSq(): number` — Returns the squared length over all four components.
<a id="member-length"></a>
- `length(): number` — Returns the Euclidean length over all four components.
<a id="member-normalize"></a>
- `normalize(): Vector4` — Scales the vector to unit length over all four components. A zero vector stays zero.
<a id="member-lerp"></a>
- `lerp(target: Vector4, t: number): Vector4` — Moves the vector toward `target` by the factor `t`. A `t` outside 0 to 1 extrapolates.
<a id="member-equalsapprox"></a>
- `equalsApprox(v: Vector4, epsilon?: number): boolean` — Returns true when each component differs by at most `epsilon`, which defaults to 1e-6.
<a id="member-setscalar"></a>
- `setScalar(value: number): Vector4` — Sets all components to the same number.
<a id="member-setx"></a>
- `setX(value: number): Vector4` — Sets `x` and calls the hook.
<a id="member-sety"></a>
- `setY(value: number): Vector4` — Sets `y` and calls the hook.
<a id="member-setz"></a>
- `setZ(value: number): Vector4` — Sets `z` and calls the hook.
<a id="member-setw"></a>
- `setW(value: number): Vector4` — Sets `w` and calls the hook.
<a id="member-addscalar"></a>
- `addScalar(value: number): Vector4` — Adds a number to every component.
<a id="member-addvectors"></a>
- `addVectors(a: Vector4, b: Vector4): Vector4` — Sets the vector to `a + b`.
<a id="member-subscalar"></a>
- `subScalar(value: number): Vector4` — Subtracts a number from every component.
<a id="member-subvectors"></a>
- `subVectors(a: Vector4, b: Vector4): Vector4` — Sets the vector to `a - b`.
<a id="member-divide"></a>
- `divide(v: Vector4): Vector4` — Divides by `v` component by component.
<a id="member-multiply"></a>
- `multiply(v: Vector4): Vector4` — Multiplies by `v` component by component.
<a id="member-addscaledvector"></a>
- `addScaledVector(v: Vector4, s: number): Vector4` — Adds `v * s`.
<a id="member-negate"></a>
- `negate(): Vector4` — Reverses the sign of all four components.
<a id="member-min"></a>
- `min(v: Vector4): Vector4` — Keeps the smaller of each pair of components.
<a id="member-max"></a>
- `max(v: Vector4): Vector4` — Keeps the larger of each pair of components.
<a id="member-clamp"></a>
- `clamp(min: Vector4, max: Vector4): Vector4` — Limits each component to the range from `min` to `max` of the same component.
<a id="member-clampscalar"></a>
- `clampScalar(min: number, max: number): Vector4` — Limits all components to one numeric range.
<a id="member-floor"></a>
- `floor(): Vector4` — Rounds every component down.
<a id="member-ceil"></a>
- `ceil(): Vector4` — Rounds every component up.
<a id="member-round"></a>
- `round(): Vector4` — Rounds every component with `Math.round`, so a half goes toward positive infinity.
<a id="member-roundtozero"></a>
- `roundToZero(): Vector4` — Removes the fractional part of every component.
<a id="member-manhattanlength"></a>
- `manhattanLength(): number` — Returns the sum of the absolute values of the four components.
<a id="member-setlength"></a>
- `setLength(length: number): Vector4` — Scales the vector to the given length. A zero vector stays zero.
<a id="member-clamplength"></a>
- `clampLength(min: number, max: number): Vector4` — Limits the length to the range from `min` to `max` and keeps the direction. A zero vector stays zero.
<a id="member-lerpvectors"></a>
- `lerpVectors(a: Vector4, b: Vector4, t: number): Vector4` — Sets the vector to the linear interpolation from `a` to `b`. Either input can be the receiver.
<a id="member-equals"></a>
- `equals(v: Vector4): boolean` — Returns true when all components are exactly equal.
<a id="member-applymatrix4"></a>
- `applyMatrix4(m: Matrix4): Vector4` — Multiplies the column vector by the matrix `m`, with no division by `w`.
<a id="member-getcomponent"></a>
- `getComponent(index: number): number` — Returns the component at index 0 to 3. Another index throws an `Error`.
<a id="member-setcomponent"></a>
- `setComponent(index: number, value: number): Vector4` — Sets the component at index 0 to 3. Another index throws an `Error`.
<a id="member-width"></a>
- `width: number` — Another name for `z`. Assignment calls `onChanged`.
<a id="member-height"></a>
- `height: number` — Another name for `w`. Assignment calls `onChanged`.
<a id="member-fromarray"></a>
- `fromArray(array: ArrayLike<number>, offset?: number): Vector4` — Reads four consecutive numbers, starting at `offset`.
<a id="member-toarray"></a>
- `toArray(array?: undefined, offset?: number): number[]` — Writes the components to an array at `offset`, or to a new array, and returns that array.
<a id="member-frombufferattribute"></a>
- `fromBufferAttribute(attribute: { getX(index: number): number; getY(index: number): number; getZ(index: number): number; getW(index: number): number; }, index: number): Vector4` — Reads the four values of one element through `getX`, `getY`, `getZ` and `getW`.
<a id="member-setfrommatrixposition"></a>
- `setFromMatrixPosition(m: Matrix4): Vector4` — Copies the fourth column of the matrix.
<a id="member-setaxisanglefromquaternion"></a>
- `setAxisAngleFromQuaternion(q: Quaternion): Vector4` — Writes the unit axis of a unit quaternion to `x`, `y`, `z` and its angle in radians to `w`.
<a id="member-setaxisanglefromrotationmatrix"></a>
- `setAxisAngleFromRotationMatrix(matrix: Matrix4): Vector4` — Writes the axis and the shortest angle, in radians, of the pure rotation in the upper-left 3x3 part of the matrix.

## Examples

Additional imports for these examples

```ts
import { Vector4, Vector3, Matrix4, Quaternion } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Construct a vector. Every operation includes `w`.

**In[1]:=**
```ts
const v = new Vector4(1, 2, 3, 4).scale(2);
const dot = v.dot(new Vector4(1, 1, 1, 1));
console.log(v.toArray(), dot);
assert.deepEqual(v.toArray(), [2, 4, 6, 8]);
assert.equal(dot, 20);
```
**Out[1]=**
```text
[2,4,6,8] 20
```

Transform a point, which has `w` = 1, and a direction, which has `w` = 0. Only the point takes the translation.

**In[2]:=**
```ts
const m = new Matrix4().makeTranslation(10, 0, 0);
const point = new Vector4(1, 2, 3, 1).applyMatrix4(m).toArray();
const direction = new Vector4(1, 2, 3, 0).applyMatrix4(m).toArray();
console.log(point, direction);
assert.deepEqual(point, [11, 2, 3, 1]);
assert.deepEqual(direction, [1, 2, 3, 0]);
```
**Out[2]=**
```text
[11,2,3,1] [1,2,3,0]
```

### Scope

Read the axis and the angle of a quaternion. The angle is in radians.

**In[3]:=**
```ts
const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
const v = new Vector4().setAxisAngleFromQuaternion(q);
console.log(v.toArray().map((c) => c.toFixed(4)).join(' '));
assert.ok(v.equalsApprox(new Vector4(0, 1, 0, Math.PI / 2)));
assert.equal(v.w.toFixed(4), '1.5708');
```
**Out[3]=**
```text
0.0000 1.0000 0.0000 1.5708
```

The component order of the quaternion is (x, y, z, w). The fourth component gives the angle.

**In[4]:=**
```ts
const half = Math.PI / 6;
const q = new Quaternion(Math.sin(half), 0, 0, Math.cos(half));
const v = new Vector4().setAxisAngleFromQuaternion(q);
const degrees = (v.w * 180) / Math.PI;
console.log(v.x.toFixed(3), degrees.toFixed(3));
assert.ok(Math.abs(v.x - 1) < 1e-12 && v.y === 0 && v.z === 0);
assert.ok(Math.abs(degrees - 60) < 1e-9);
```
**Out[4]=**
```text
1.000 60.000
```

Read the axis and the angle of a rotation matrix.

**In[5]:=**
```ts
const m = new Matrix4().makeRotationZ(0.5);
const v = new Vector4().setAxisAngleFromRotationMatrix(m);
console.log(v.toArray().map((c) => c.toFixed(4)).join(' '));
assert.ok(v.equalsApprox(new Vector4(0, 0, 1, 0.5), 1e-12));
assert.equal(v.w.toFixed(4), '0.5000');
```
**Out[5]=**
```text
0.0000 0.0000 1.0000 0.5000
```

Copy the translation column of a matrix, and copy a `Vector3` as a point.

**In[6]:=**
```ts
const column = new Vector4().setFromMatrixPosition(new Matrix4().makeTranslation(4, 5, 6)).toArray();
const point = new Vector4().copy(new Vector3(1, 2, 3)).toArray();
console.log(column, point);
assert.deepEqual(column, [4, 5, 6, 1]);
assert.deepEqual(point, [1, 2, 3, 1]);
```
**Out[6]=**
```text
[4,5,6,1] [1,2,3,1]
```

### Properties and Relations

Division by `w` after `applyMatrix4` gives the result of `Vector3.applyProjection`.

**In[7]:=**
```ts
const projection = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3);
const clip = new Vector4(0, 0, -3, 1).applyMatrix4(projection);
const depth = clip.z / clip.w;
const direct = new Vector3(0, 0, -3).applyProjection(projection).z;
console.log(clip.w, depth, direct);
assert.equal(clip.w, 3);
assert.equal(depth, 1);
assert.equal(direct, 1);
```
**Out[7]=**
```text
3 1 1
```

`Quaternion.setFromAxisAngle` converts the axis and the angle back to the same rotation.

**In[8]:=**
```ts
const q = new Quaternion().setFromEuler({ x: 0.3, y: 0.4, z: 0.5, order: 'XYZ' });
const v = new Vector4().setAxisAngleFromQuaternion(q);
const back = new Quaternion().setFromAxisAngle(new Vector3(v.x, v.y, v.z), v.w);
const same = back.equalsApprox(q, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[8]=**
```text
true
```

### Possible Issues

`w` defaults to 0, so a new vector is not a homogeneous point. A translation does not move it.

**In[9]:=**
```ts
const m = new Matrix4().makeTranslation(10, 0, 0);
const moved = new Vector4(1, 2, 3).applyMatrix4(m).toArray();
console.log(moved);
assert.deepEqual(moved, [1, 2, 3, 0]);
```
**Out[9]=**
```text
[1,2,3,0]
```

`q` and `-q` are the same rotation, but `setAxisAngleFromQuaternion` gives a different axis and angle for each one. The angle for `-q` is 2π minus the angle for `q`.

**In[10]:=**
```ts
const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1);
const minus = new Quaternion(-q.x, -q.y, -q.z, -q.w);
const a = new Vector4().setAxisAngleFromQuaternion(q);
const b = new Vector4().setAxisAngleFromQuaternion(minus);
console.log(a.z, a.w.toFixed(4), b.z, b.w.toFixed(4));
assert.equal(a.z, 1);
assert.equal(b.z, -1);
assert.ok(Math.abs(a.w - 1) < 1e-12 && Math.abs(b.w - (2 * Math.PI - 1)) < 1e-12);
```
**Out[10]=**
```text
1 1.0000 -1 5.2832
```

`width` and `height` are `z` and `w`, not `x` and `y`.

**In[11]:=**
```ts
const viewport = new Vector4(0, 0, 640, 480);
console.log(viewport.width, viewport.height);
assert.equal(viewport.width, 640);
assert.equal(viewport.height, 480);
```
**Out[11]=**
```text
640 480
```

## See Also

[`Vector2`](Vector2.md) · [`Vector3`](Vector3.md) · [`Matrix4`](../matrices/Matrix4.md) · [`Quaternion`](../rotations/Quaternion.md)

## Reference

- [Public API index](../../../API.md)
- [Vectors category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/vector4.ts#L26`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/vector4.ts#L26)

<!-- END GENERATED -->
