[fourJS Reference](../../index.md) / [Vectors](index.md) / Vector2

# Vector2

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/vector2.ts:28`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/vector2.ts#L28)

**Usage**

```ts
new Vector2(x = 0, y = 0)
```

`Vector2` is a mutable vector with the numeric fields `x` and `y`, used for 2D positions, directions, sizes and texture coordinates.

## Import

```ts
import { Vector2 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Vector2 } from 'fourJS/math';
import { Vector2 } from '@fourjs/math';
```

## Details

- A method that produces a vector writes into the receiver and returns it, so calls can be chained. `clone()` is the only method that constructs another vector; it uses the constructor of the receiver, so a subclass instance gives a subclass instance.
- Scalar queries do not change the vector. These include `dot`, `cross`, `length`, `lengthSq`, `distanceTo`, `angle`, `angleTo`, `manhattanLength`, `equals` and `equalsApprox`.
- `cross(v)` returns the number `x * v.y - y * v.x`, which is the Z component of the 3D cross product. It is positive when `v` is counter-clockwise from the receiver, with +X to the right and +Y up.
- All angles are in radians. `angle()` measures counter-clockwise from +X and returns a value from 0 to 2π. `angleTo(v)` is unsigned, from 0 to π, and is π/2 when either vector is zero.
- `rotateAround(center, angle)` rotates the point counter-clockwise for a positive angle, with +Y up.
- `applyMatrix3(m)` transforms the vector as a 2D point with an implicit third component of 1. It ignores the bottom row of the matrix and does not divide.
- `normalize()` leaves a zero vector at zero. The test uses the squared length, so a component of about 1.34e154 or more overflows and every finite component becomes 0, and a vector with both components below about 1.57e-162 is left unchanged.
- Several names do the same operation: `scale` and `multiplyScalar`, `addScaled` and `addScaledVector`, `distanceToSq` and `distanceToSquared`. `width` and `height` read and write `x` and `y`.
- `equalsApprox(v, epsilon = 1e-6)` compares each component with an absolute tolerance. `equals` compares exactly.
- `getComponent` and `setComponent` throw `Error: index is out of range: <index>` for an index other than 0 or 1.
- Mutating methods call the optional `onChanged` hook after they write. A direct field write such as `v.x = 1` does not call it, and `copy` and `clone` do not copy it.

### TypeScript signatures

```ts
class Vector2
new Vector2(x?: number, y?: number): Vector2
```

## Public Members

<a id="member-isvector2"></a>
- `isVector2: true` — Always `true`. Identifies a two-component vector.
<a id="member-x"></a>
- `x: number` — The X component. The constructor defaults it to 0. A direct write such as `v.x = 1` does not call `onChanged`.
<a id="member-y"></a>
- `y: number` — The Y component. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional hook that mutating methods call after they write. `copy` and `clone` do not copy it.
<a id="member-set"></a>
- `set(x: number, y: number): Vector2` — Sets both components.
<a id="member-copy"></a>
- `copy(v: Vector2): Vector2` — Copies the components of `v`. The hook of `v` is not copied.
<a id="member-clone"></a>
- `clone(): Vector2` — Returns a new vector with the same components and no hook, made with the constructor of the receiver.
<a id="member-add"></a>
- `add(v: Vector2): Vector2` — Adds `v` component by component.
<a id="member-sub"></a>
- `sub(v: Vector2): Vector2` — Subtracts `v` component by component.
<a id="member-scale"></a>
- `scale(s: number): Vector2` — Multiplies both components by the number `s`.
<a id="member-multiplyscalar"></a>
- `multiplyScalar(s: number): Vector2` — Same operation as `scale`.
<a id="member-dividescalar"></a>
- `divideScalar(s: number): Vector2` — Multiplies both components by `1 / s`. A divisor of 0 does not throw.
<a id="member-distancetosquared"></a>
- `distanceToSquared(v: Vector2): number` — Same operation as `distanceToSq`.
<a id="member-addscaledvector"></a>
- `addScaledVector(v: Vector2, s: number): Vector2` — Same operation as `addScaled`.
<a id="member-dot"></a>
- `dot(v: Vector2): number` — Returns the dot product with `v`.
<a id="member-lengthsq"></a>
- `lengthSq(): number` — Returns the squared length.
<a id="member-length"></a>
- `length(): number` — Returns the Euclidean length.
<a id="member-normalize"></a>
- `normalize(): Vector2` — Scales the vector to unit length. A zero vector stays zero.
<a id="member-lerp"></a>
- `lerp(target: Vector2, t: number): Vector2` — Moves the vector toward `target` by the factor `t`. A `t` outside 0 to 1 extrapolates.
<a id="member-equalsapprox"></a>
- `equalsApprox(v: Vector2, epsilon?: number): boolean` — Returns true when each component differs by at most `epsilon`, which defaults to 1e-6.
<a id="member-distanceto"></a>
- `distanceTo(v: Vector2): number` — Returns the Euclidean distance to `v`.
<a id="member-distancetosq"></a>
- `distanceToSq(v: Vector2): number` — Returns the squared distance to `v`.
<a id="member-negate"></a>
- `negate(): Vector2` — Reverses the sign of both components.
<a id="member-multiply"></a>
- `multiply(v: Vector2): Vector2` — Multiplies by `v` component by component.
<a id="member-min"></a>
- `min(v: Vector2): Vector2` — Keeps the smaller of each pair of components.
<a id="member-max"></a>
- `max(v: Vector2): Vector2` — Keeps the larger of each pair of components.
<a id="member-addscaled"></a>
- `addScaled(v: Vector2, s: number): Vector2` — Adds `v * s`.
<a id="member-cross"></a>
- `cross(v: Vector2): number` — Returns `x * v.y - y * v.x`. The value is positive when `v` is counter-clockwise from this vector.
<a id="member-setscalar"></a>
- `setScalar(value: number): Vector2` — Sets both components to the same number.
<a id="member-setx"></a>
- `setX(value: number): Vector2` — Sets `x` and calls the hook.
<a id="member-sety"></a>
- `setY(value: number): Vector2` — Sets `y` and calls the hook.
<a id="member-addscalar"></a>
- `addScalar(value: number): Vector2` — Adds a number to both components.
<a id="member-addvectors"></a>
- `addVectors(a: Vector2, b: Vector2): Vector2` — Sets the vector to `a + b`.
<a id="member-subscalar"></a>
- `subScalar(value: number): Vector2` — Subtracts a number from both components.
<a id="member-subvectors"></a>
- `subVectors(a: Vector2, b: Vector2): Vector2` — Sets the vector to `a - b`.
<a id="member-divide"></a>
- `divide(v: Vector2): Vector2` — Divides by `v` component by component.
<a id="member-clamp"></a>
- `clamp(min: Vector2, max: Vector2): Vector2` — Limits each component to the range from `min` to `max` of the same component.
<a id="member-clampscalar"></a>
- `clampScalar(min: number, max: number): Vector2` — Limits both components to one numeric range.
<a id="member-floor"></a>
- `floor(): Vector2` — Rounds both components down.
<a id="member-ceil"></a>
- `ceil(): Vector2` — Rounds both components up.
<a id="member-round"></a>
- `round(): Vector2` — Rounds both components with `Math.round`, so a half goes toward positive infinity.
<a id="member-roundtozero"></a>
- `roundToZero(): Vector2` — Removes the fractional part of both components.
<a id="member-manhattanlength"></a>
- `manhattanLength(): number` — Returns `|x| + |y|`.
<a id="member-manhattandistanceto"></a>
- `manhattanDistanceTo(v: Vector2): number` — Returns the sum of the absolute component differences.
<a id="member-angleto"></a>
- `angleTo(v: Vector2): number` — Returns the unsigned angle to `v` in radians, or π/2 when either vector is zero.
<a id="member-setlength"></a>
- `setLength(length: number): Vector2` — Scales the vector to the given length. A zero vector stays zero.
<a id="member-clamplength"></a>
- `clampLength(min: number, max: number): Vector2` — Limits the length to the range from `min` to `max` and keeps the direction. A zero vector stays zero.
<a id="member-lerpvectors"></a>
- `lerpVectors(a: Vector2, b: Vector2, t: number): Vector2` — Sets the vector to the linear interpolation from `a` to `b`. Either input can be the receiver.
<a id="member-equals"></a>
- `equals(v: Vector2): boolean` — Returns true when both components are exactly equal.
<a id="member-angle"></a>
- `angle(): number` — Returns the counter-clockwise angle from +X in radians, from 0 to 2π.
<a id="member-rotatearound"></a>
- `rotateAround(center: Vector2, angle: number): Vector2` — Rotates the point about `center` by an angle in radians, counter-clockwise when the angle is positive.
<a id="member-getcomponent"></a>
- `getComponent(index: number): number` — Returns the component at index 0 or 1. Another index throws an `Error`.
<a id="member-setcomponent"></a>
- `setComponent(index: number, value: number): Vector2` — Sets the component at index 0 or 1. Another index throws an `Error`.
<a id="member-width"></a>
- `width: number` — Another name for `x`. Assignment calls `onChanged`.
<a id="member-height"></a>
- `height: number` — Another name for `y`. Assignment calls `onChanged`.
<a id="member-fromarray"></a>
- `fromArray(array: ArrayLike<number>, offset?: number): Vector2` — Reads two consecutive numbers, starting at `offset`.
<a id="member-toarray"></a>
- `toArray(array?: undefined, offset?: number): number[]` — Writes the components to an array at `offset`, or to a new array, and returns that array.
<a id="member-frombufferattribute"></a>
- `fromBufferAttribute(attribute: { getX(index: number): number; getY(index: number): number; }, index: number): Vector2` — Reads the X and Y values of one element through `getX(index)` and `getY(index)`.
<a id="member-applymatrix3"></a>
- `applyMatrix3(m: Matrix3): Vector2` — Transforms the vector as a point with a third component of 1. The bottom row of the matrix is ignored.

## Examples

Additional imports for these examples

```ts
import { Vector2, Matrix3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Construct a vector, and combine it with another one in place.

**In[1]:=**
```ts
const v = new Vector2(1, 2);
v.add(new Vector2(2, 0)).scale(2);
const result = v.toArray();
console.log(result);
assert.deepEqual(result, [6, 4]);
```
**Out[1]=**
```text
[6,4]
```

Length, dot product and cross product. The cross product of two 2D vectors is a number.

**In[2]:=**
```ts
const length = new Vector2(3, 4).length();
const dot = new Vector2(1, 2).dot(new Vector2(3, 4));
const cross = new Vector2(1, 0).cross(new Vector2(0, 1));
console.log(length, dot, cross);
assert.equal(length, 5);
assert.equal(dot, 11);
assert.equal(cross, 1);
```
**Out[2]=**
```text
5 11 1
```

### Scope

Rotate a point about a center. A positive quarter turn is counter-clockwise.

**In[3]:=**
```ts
const p = new Vector2(3, 1).rotateAround(new Vector2(1, 1), Math.PI / 2);
console.log(p.x.toFixed(3), p.y.toFixed(3));
assert.ok(Math.abs(p.x - 1) < 1e-12 && Math.abs(p.y - 3) < 1e-12);
```
**Out[3]=**
```text
1.000 3.000
```

Transform a point with a homogeneous 2D matrix. The translation applies.

**In[4]:=**
```ts
const m = new Matrix3().makeTranslation(10, 20);
const moved = new Vector2(1, 2).applyMatrix3(m).toArray();
console.log(moved);
assert.deepEqual(moved, [11, 22]);
```
**Out[4]=**
```text
[11,22]
```

Interpolate, clamp and limit the length.

**In[5]:=**
```ts
const middle = new Vector2(0, 0).lerp(new Vector2(10, 20), 0.5).toArray();
const clamped = new Vector2(-5, 0.5).clampScalar(0, 1).toArray();
const limited = new Vector2(0, 10).clampLength(0, 4).toArray();
console.log(middle, clamped, limited);
assert.deepEqual(middle, [5, 10]);
assert.deepEqual(clamped, [0, 0.5]);
assert.deepEqual(limited, [0, 4]);
```
**Out[5]=**
```text
[5,10] [0,0.5] [0,4]
```

Read and write packed storage, and iterate over the components.

**In[6]:=**
```ts
const packed = new Float32Array(4);
new Vector2(1, 2).toArray(packed, 2);
const copy = [...new Vector2().fromArray(packed, 2)];
console.log(packed, copy);
assert.deepEqual(Array.from(packed), [0, 0, 1, 2]);
assert.deepEqual(copy, [1, 2]);
```
**Out[6]=**
```text
[0,0,1,2] [1,2]
```

### Properties and Relations

Methods return the receiver. Use `clone` to keep the original.

**In[7]:=**
```ts
const a = new Vector2(1, 1);
const b = a.clone().scale(3);
const same = a.scale(2) === a;
console.log(same, a.toArray(), b.toArray());
assert.equal(same, true);
assert.deepEqual(a.toArray(), [2, 2]);
assert.deepEqual(b.toArray(), [3, 3]);
```
**Out[7]=**
```text
true [2,2] [3,3]
```

`angle` goes counter-clockwise from 0 to 2π, but `Math.atan2` returns a value from -π to π.

**In[8]:=**
```ts
const down = new Vector2(0, -1);
const full = down.angle() / Math.PI;
const signed = Math.atan2(down.y, down.x) / Math.PI;
console.log(full, signed);
assert.equal(full, 1.5);
assert.equal(signed, -0.5);
```
**Out[8]=**
```text
1.5 -0.5
```

The sign of `cross` gives the direction of the turn. `angleTo` has no sign.

**In[9]:=**
```ts
const a = new Vector2(1, 0);
const left = new Vector2(1, 1);
const right = new Vector2(1, -1);
const signs = [a.cross(left), a.cross(right)];
const degrees = [a.angleTo(left), a.angleTo(right)].map((r) => Math.round((r * 180) / Math.PI));
console.log(signs, degrees);
assert.deepEqual(signs, [1, -1]);
assert.deepEqual(degrees, [45, 45]);
```
**Out[9]=**
```text
[1,-1] [45,45]
```

`onChanged` runs for a mutating method and for the `width` setter, but not for a direct write to `x`.

**In[10]:=**
```ts
const v = new Vector2(3, 4);
let calls = 0;
v.onChanged = () => {
  calls += 1;
};
v.normalize();
v.width = 5;
v.x = 9;
const hookCopied = v.clone().onChanged !== undefined;
console.log(calls, hookCopied);
assert.equal(calls, 2);
assert.equal(hookCopied, false);
```
**Out[10]=**
```text
2 false
```

### Possible Issues

Methods change the receiver. An expression such as `a.sub(b)` does not leave `a` as it was.

**In[11]:=**
```ts
const a = new Vector2(5, 5);
const distance = a.sub(new Vector2(2, 1)).length();
console.log(distance, a.toArray());
assert.equal(distance, 5);
assert.deepEqual(a.toArray(), [3, 4]);
```
**Out[11]=**
```text
5 [3,4]
```

`normalize` does not always give a unit vector. A zero vector stays zero, and a very large vector overflows to zero.

**In[12]:=**
```ts
const zero = new Vector2(0, 0).normalize().toArray();
const huge = new Vector2(1e200, 0).normalize().toArray();
console.log(zero, huge);
assert.deepEqual(zero, [0, 0]);
assert.deepEqual(huge, [0, 0]);
```
**Out[12]=**
```text
[0,0] [0,0]
```

`round` moves a half toward positive infinity, so -2.5 becomes -2.

**In[13]:=**
```ts
const rounded = new Vector2(2.5, -2.5).round().toArray();
console.log(rounded);
assert.deepEqual(rounded, [3, -2]);
```
**Out[13]=**
```text
[3,-2]
```

An index other than 0 or 1 throws.

**In[14]:=**
```ts
let message = '';
try {
  new Vector2().getComponent(2);
} catch (e) {
  message = e.name + ': ' + e.message;
}
console.log(message);
assert.equal(message, 'Error: index is out of range: 2');
```
**Out[14]=**
```text
Error: index is out of range: 2
```

## See Also

[`Vector3`](Vector3.md) · [`Vector4`](Vector4.md) · [`Matrix3`](../matrices/Matrix3.md) · [`Box2`](../geometry/Box2.md) · [`Rectangle2`](../geometry/Rectangle2.md)

## Reference

- [Public API index](../../../API.md)
- [Vectors category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/vector2.ts#L28`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/vector2.ts#L28)

<!-- END GENERATED -->
