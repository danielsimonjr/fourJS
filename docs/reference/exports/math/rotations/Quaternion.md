[fourJS Reference](../../index.md) / [Rotations](index.md) / Quaternion

# Quaternion

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/quaternion.ts:120`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/quaternion.ts#L120)

**Usage**

```ts
new Quaternion(x = 0, y = 0, z = 0, w = 1)
```

`Quaternion` is a mutable quaternion with the fields `x`, `y`, `z` and `w` that represents a 3D rotation when it has unit length.

## Import

```ts
import { Quaternion } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Quaternion } from 'fourJS/math';
import { Quaternion } from '@fourjs/math';
```

## Details

- The default value `(0, 0, 0, 1)` is the identity rotation. The component order is x, y, z, w in the constructor, `set`, `toArray`, `fromArray`, `toJSON` and iteration.
- All angles are in radians. The world is right-handed with +Y up, and a positive angle is counter-clockwise when you look down the axis toward the origin.
- `a.multiply(b)` is the Hamilton product `a * b`: the result applies `b` first and `a` second. `a.premultiply(b)` gives `b * a`.
- A method that produces a rotation writes into the receiver and returns it. `clone()` is the only method that constructs a quaternion; it uses the constructor of the receiver. `rotateVector3(v, out)` writes into the required vector `out` and returns it; `v` and `out` can be the same vector.
- `rotateVector3` and `slerp` assume unit length and do not normalize their inputs. `conjugate()` is the inverse only for a unit quaternion; `invert()` also divides by the squared length.
- `setFromAxisAngle(axis, angle)` does not need a unit axis, because it normalizes the axis. A zero axis gives the identity. The test uses the squared length, so an extremely small axis such as `(1e-200, 0, 0)` also gives the identity, and an extremely large axis such as `(1e200, 0, 0)` gives a quaternion that does not have unit length.
- `setFromEuler({ x, y, z, order }, update = true)` converts intrinsic Euler angles. The `onChanged` hook does not run when `update` is false.
- `setFromUnitVectors(from, to)` gives the shortest rotation between two unit vectors. For opposite vectors it selects a perpendicular axis for the half turn.
- `setFromLookDirection(direction, up)` aims the -Z axis along `direction` and keeps +Y as close to `up` as the aim allows. When `direction` or `up` is zero, or the cross product of the two is exactly zero, the quaternion does not change and the hook does not run. A very large or very small `direction`, such as `(1e200, 0, 0)` or `(1e-200, 0, 0)`, also leaves it unchanged, because its squared length overflows or underflows. Parallel vectors whose cross product has a rounding error are not rejected.
- `slerp(target, t)` follows the shortest arc and does not clamp `t`. When the absolute value of the dot product is above 0.9995 it uses normalized linear interpolation. `slerpQuaternions` does the same for two other operands.
- `normalize()` and `invert()` give the identity for a zero quaternion.
- `q` and `-q` are the same rotation. `equalsApprox(q, epsilon = 1e-6)` accepts either sign; `equals` compares the components exactly.
- The static methods `multiplyQuaternionsFlat` and `slerpFlat` work on four consecutive numbers in packed arrays, and the output range can overlap an input range.

### TypeScript signatures

```ts
class Quaternion
new Quaternion(x?: number, y?: number, z?: number, w?: number): Quaternion
```

## Public Members

<a id="member-static-multiplyquaternionsflat"></a>
- `static multiplyQuaternionsFlat<T extends QuaternionArray>(target: T, offset: number, first: ArrayLike<number>, firstOffset: number, second: ArrayLike<number>, secondOffset: number): T` — Writes a Hamilton product into packed quaternion storage, including overlapping ranges.
<a id="member-static-slerpflat"></a>
- `static slerpFlat(target: QuaternionArray, offset: number, first: ArrayLike<number>, firstOffset: number, second: ArrayLike<number>, secondOffset: number, t: number): void` — Interpolates two packed unit rotations into a possibly overlapping output range.
<a id="member-x"></a>
- `x: number` — The X component of the vector part. The constructor defaults it to 0. `toArray` writes it first, in (x, y, z, w) order. A direct write such as `q.x = 1` does not call `onChanged`.
<a id="member-y"></a>
- `y: number` — The Y component of the vector part. The constructor defaults it to 0. `toArray` writes it second, in (x, y, z, w) order. A direct write does not call `onChanged`.
<a id="member-z"></a>
- `z: number` — The Z component of the vector part. The constructor defaults it to 0. `toArray` writes it third, in (x, y, z, w) order. A direct write does not call `onChanged`.
<a id="member-w"></a>
- `w: number` — The scalar component. The constructor defaults it to 1, so `new Quaternion()` is the identity rotation (0, 0, 0, 1). `toArray` writes it fourth, in (x, y, z, w) order. A direct write does not call `onChanged`.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional change hook invoked at the end of every mutator. Engine-internal: owners install it, user code normally leaves it unset. It is intentionally *not* copied by {@link Quaternion.copy} or {@link Quaternion.clone}.
<a id="member-isquaternion"></a>
- `isQuaternion: true` — Identifies a quaternion through the runtime type marker.
<a id="member-fromarray"></a>
- `fromArray(source: ArrayLike<number>, offset?: number): Quaternion` — Loads four consecutive components starting at the given offset.
<a id="member-toarray"></a>
- `toArray(): number[]` — Writes components in xyzw order into new or caller-owned storage.
<a id="member-frombufferattribute"></a>
- `fromBufferAttribute(attribute: { getX(index: number): number; getY(index: number): number; getZ(index: number): number; getW(index: number): number; }, index: number): Quaternion` — Loads the four components at a vertex attribute index.
<a id="member-tojson"></a>
- `toJSON(): number[]` — Serializes this rotation as an [x, y, z, w] JSON array.
<a id="member-set"></a>
- `set(x: number, y: number, z: number, w: number): Quaternion` — Sets all four components.
<a id="member-copy"></a>
- `copy(q: Quaternion): Quaternion` — Copies the components of `q` into this quaternion. The change hook is not copied.
<a id="member-clone"></a>
- `clone(): Quaternion` — Uses the same constructor with the original components. The source change hook is not copied. This is the only method constructing a quaternion (§7b).
<a id="member-identity"></a>
- `identity(): Quaternion` — Resets this quaternion to the identity rotation `(0, 0, 0, 1)`.
<a id="member-setfromaxisangle"></a>
- `setFromAxisAngle(axis: Vector3, angleRadians: number): Quaternion` — Sets this quaternion to the rotation of `angleRadians` about `axis`, counter-clockwise when looking down the axis toward the origin (right-handed, §7a). Angles are radians (§7a) — there is no degree overload. `axis` need not be unit length: it is normalized from plain scalars, with no temporary vector. A zero-length axis has no direction to rotate about, so it produces the identity rotation rather than `NaN` (defined here; the same "no-op beats poisoning the frame" reasoning as `Vector3.normalize`). The change hook fires in either case.
<a id="member-setfromeuler"></a>
- `setFromEuler(euler: { x: number; y: number; z: number; order: EulerOrder; }, update?: boolean): Quaternion` — Converts intrinsic Euler angles in radians using the supplied axis order. Pass `update = false` when synchronizing coupled Euler and quaternion properties.
<a id="member-setfromrotationmatrix"></a>
- `setFromRotationMatrix(matrix: Matrix4): Quaternion` — Reads a pure rotation from the upper-left 3×3 basis of a column-major matrix.
<a id="member-setfromunitvectors"></a>
- `setFromUnitVectors(from: Vector3, to: Vector3): Quaternion` — Builds the shortest rotation carrying one normalized direction to another.
<a id="member-angleto"></a>
- `angleTo(q: Quaternion): number` — Returns the shortest angular separation in radians between unit rotations.
<a id="member-rotatetowards"></a>
- `rotateTowards(q: Quaternion, step: number): Quaternion` — Rotates toward a unit quaternion by at most `step` radians.
<a id="member-lengthsq"></a>
- `lengthSq(): number` — Returns the squared four-dimensional Euclidean length.
<a id="member-length"></a>
- `length(): number` — Returns the four-dimensional Euclidean length.
<a id="member-equals"></a>
- `equals(q: Quaternion): boolean` — Compares all four components exactly, including their signs.
<a id="member-setfromlookdirection"></a>
- `setFromLookDirection(direction: Vector3, up: Vector3): Quaternion` — Sets this quaternion to the rotation that aims the **−Z axis** along `direction` while keeping the +Y axis as close to `up` as the aim allows (§7a: right-handed, +Y up; §7b: radians and mutable math types). −Z is the engine's one "forward" for every node, not a camera special case: `Matrix4.setPerspective` projects down −Z (plan D8), `Camera.viewMatrix` is the inverse of a world matrix built on that basis, and a directional or spot light shines along its node's −Z (§68). One convention means a rig aims a camera and a light with the same call. Neither argument need be unit length and `up` need not be perpendicular to `direction`: the basis is built as ```text zAxis = normalize(−direction) // local +Z, opposite the aim xAxis = normalize(up × zAxis) // local +X yAxis = zAxis × xAxis // local +Y, already unit ``` and converted with Shepperd's method, so the result is a unit quaternion built from an exactly orthonormal basis. Allocates nothing — the basis uses reusable vectors — and writes through a single `set(...)`, so the change hook fires exactly once. ## Degenerate input leaves this quaternion **unchanged** A zero-length `direction`, a zero-length `up`, an `up` parallel to `direction`, or a non-finite component of either leaves every component alone and does **not** fire the change hook: there is no rotation those inputs describe, and the two rejected alternatives are both worse. Resetting to the identity substitutes a different, plausible-looking orientation for the failure (the reasoning `Matrix4.invert` already gives for refusing a singular matrix); picking a fallback `up` silently rewrites the aim the caller asked for. Leaving the previous aim in place is the only outcome that neither invents nor destroys information. The math package validates nothing (see `Matrix4.setPerspective`), so this method reports nothing either. `Node.lookAt` in `@fourjs/scene` is the policy layer: it makes the same two tests on its own inputs and throws, so a scene node never reaches the silent branch.
<a id="member-multiply"></a>
- `multiply(q: Quaternion): Quaternion` — Hamilton product `this = this * q`: the resulting rotation applies `q` first and this quaternion second. Aliasing-safe — `q` may be `this`.
<a id="member-premultiply"></a>
- `premultiply(q: Quaternion): Quaternion` — Composes the rotation on the left, applying this quaternion first.
<a id="member-multiplyquaternions"></a>
- `multiplyQuaternions(a: Quaternion, b: Quaternion): Quaternion` — Writes the Hamilton product of two quaternions. Either input may be the receiver.
<a id="member-conjugate"></a>
- `conjugate(): Quaternion` — Negates the vector part, giving the conjugate. For a **unit** quaternion this is the inverse rotation; for a non-unit quaternion it is not (the inverse would also divide by the squared length).
<a id="member-normalize"></a>
- `normalize(): Quaternion` — Scales this quaternion to unit length. Zero-length behaviour (defined here): a zero-length quaternion is not a rotation at all and cannot be scaled into one, so it is reset to the identity rather than producing `NaN`. This differs from `Vector3.normalize`, which leaves the zero vector alone — the zero *vector* is a legitimate value downstream, the zero *quaternion* never is. The change hook fires in either case. Range behaviour — the guard below tests the **squared** length, so three ranges do not produce a unit quaternion and none of them reports an error (measured from a consumer seat, dogfood cycle 10): - **Underflow.** A squared length that rounds to `0` (components below about `1.57e-162`) is read as zero length, so the quaternion is **reset to the identity** — a tiny but real rotation is discarded silently. - **Overflow.** A component at or above `1.3407807929942597e+154` squares to `Infinity`, so the reciprocal is `0` and every component becomes `0`, including `w`. Unlike the zero-length branch, this leaves the **zero** quaternion rather than the identity. - **Non-finite input.** A `NaN` component makes `lengthSquared > 0` false, so the quaternion is reset to the identity; an infinite component gives `NaN` in that slot and `0` in the others.
<a id="member-slerp"></a>
- `slerp(target: Quaternion, t: number): Quaternion` — Spherically interpolates this quaternion toward `target` by `t`, mutating this quaternion. `t = 0` leaves it unchanged, `t = 1` makes it equal to `target` (up to sign — see below). Values outside `[0, 1]` extrapolate along the same arc; no clamping is applied. Both inputs are assumed unit length. Shortest arc (plan D8): `q` and `-q` denote the same rotation, so when the dot product is negative the *target's* components are negated for the interpolation. The result then travels the short way round, and at `t = 1` equals `-target` — the same rotation as `target`, with opposite components. Nearly parallel inputs (dot above `SLERP_LINEAR_THRESHOLD`, 0.9995) fall back to normalized linear interpolation, which avoids dividing by `sin(theta)` as `theta` goes to zero. See that constant for the error bound.
<a id="member-slerpquaternions"></a>
- `slerpQuaternions(start: Quaternion, target: Quaternion, t: number): Quaternion` — Interpolates along the shortest arc between two unit quaternions into this receiver.
<a id="member-rotatevector3"></a>
- `rotateVector3(v: Vector3, out: Vector3): Vector3` — Rotates `v` by this (unit) quaternion and writes the result into `out`, which is **required** (plan D7: the result is not `this`, so the caller owns the storage — nothing here allocates). Returns `out`. Aliasing-safe: `v` and `out` may be the same vector; `v` is read into scalars before `out` is written. This quaternion is not modified and its change hook does not fire; `out` is written through `Vector3.set`, so `out`'s hook fires exactly once. Uses `v' = v + 2 * w * (u x v) + 2 * (u x (u x v))` with `u = (x, y, z)`, the standard expansion of `q * v * q⁻¹` for unit `q`.
<a id="member-dot"></a>
- `dot(q: Quaternion): number` — Four-component dot product with `q`. Does not mutate; `|dot| = 1` for equal rotations of unit quaternions.
<a id="member-invert"></a>
- `invert(): Quaternion` — Inverts this quaternion: the conjugate divided by `lengthSq`, so it is correct for non-unit input too (unlike {@link Quaternion.conjugate}). Zero-length input becomes the identity, the same policy as {@link Quaternion.normalize}. Fires the change hook once.
<a id="member-equalsapprox"></a>
- `equalsApprox(q: Quaternion, epsilon?: number): boolean` — Sign-insensitive approximate equality: true when every component matches `q` within `epsilon`, **or** every component matches `-q`, because `q` and `-q` encode the same rotation.

## Examples

Additional imports for these examples

```ts
import { Quaternion, Vector3, Matrix4 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Rotate the +X axis by a quarter turn about +Y. The result is -Z.

**In[1]:=**
```ts
const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
const v = q.rotateVector3(new Vector3(1, 0, 0), new Vector3());
console.log(v.toArray().map((c) => Math.round(c)));
assert.ok(v.equalsApprox(new Vector3(0, 0, -1)));
```
**Out[1]=**
```text
[0,0,-1]
```

Interpolate halfway between two rotations.

**In[2]:=**
```ts
const start = new Quaternion();
const end = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1);
const middle = start.clone().slerp(end, 0.5);
console.log(middle.angleTo(start).toFixed(4), middle.angleTo(end).toFixed(4));
assert.equal(middle.angleTo(start).toFixed(4), "0.5000");
assert.equal(middle.angleTo(end).toFixed(4), "0.5000");
```
**Out[2]=**
```text
0.5000 0.5000
```

### Scope

Convert intrinsic Euler angles.

**In[3]:=**
```ts
const q = new Quaternion().setFromEuler({ x: 0, y: Math.PI, z: 0, order: 'XYZ' });
console.log(q.toArray().map((c) => c.toFixed(3)).join(' '));
[0, 1, 0, 0].forEach((c, i) => assert.ok(Math.abs(q.toArray()[i] - c) < 1e-6));
```
**Out[3]=**
```text
0.000 1.000 0.000 0.000
```

Rotate one direction onto another. Opposite directions are also valid.

**In[4]:=**
```ts
const from = new Vector3(0, 0, 1);
for (const to of [new Vector3(0, 1, 0), new Vector3(0, 0, -1)]) {
  const q = new Quaternion().setFromUnitVectors(from, to);
  const logged1 = from.clone().applyQuaternion(q).equalsApprox(to);
  const logged2 = q.angleTo(new Quaternion()).toFixed(4);
  console.log(logged1, logged2);
}
for (const [to, angle] of [[new Vector3(0, 1, 0), Math.PI / 2], [new Vector3(0, 0, -1), Math.PI]]) {
  const turn = new Quaternion().setFromUnitVectors(from, to);
  assert.ok(from.clone().applyQuaternion(turn).equalsApprox(to));
  assert.ok(Math.abs(turn.angleTo(new Quaternion()) - angle) < 1e-6);
}
```
**Out[4]=**
```text
true 1.5708
true 3.1416
```

Aim the -Z axis along a direction. The direction does not need unit length.

**In[5]:=**
```ts
const q = new Quaternion().setFromLookDirection(new Vector3(5, 0, 0), new Vector3(0, 1, 0));
const forward = new Vector3(0, 0, -1).applyQuaternion(q);
const up = new Vector3(0, 1, 0).applyQuaternion(q);
console.log(forward.equalsApprox(new Vector3(1, 0, 0)), up.equalsApprox(new Vector3(0, 1, 0)));
assert.ok(forward.equalsApprox(new Vector3(1, 0, 0)));
assert.ok(up.equalsApprox(new Vector3(0, 1, 0)));
for (const x of [1e200, 1e-200]) {
  const kept = new Quaternion(0, 1, 0, 0).setFromLookDirection(new Vector3(x, 0, 0), new Vector3(0, 1, 0));
  assert.deepEqual(kept.toArray(), [0, 1, 0, 0]);
}
```
**Out[5]=**
```text
true true
```

Turn toward a target by a limited angle for each step.

**In[6]:=**
```ts
const target = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
const q = new Quaternion();
for (let i = 0; i < 3; i += 1) {
  q.rotateTowards(target, 0.4);
  console.log(q.angleTo(target).toFixed(3));
}
const stepped = new Quaternion();
for (const left of [0.6, 0.2, 0]) {
  stepped.rotateTowards(target, 0.4);
  assert.ok(Math.abs(stepped.angleTo(target) - left) < 1e-6);
}
```
**Out[6]=**
```text
0.600
0.200
0.000
```

### Properties and Relations

In a product, the right operand applies first.

**In[7]:=**
```ts
const a = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
const b = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
const v = new Vector3(1, 2, 3);
const product = v.clone().applyQuaternion(a.clone().multiply(b));
const steps = v.clone().applyQuaternion(b).applyQuaternion(a);
console.log(product.equalsApprox(steps, 1e-12));
assert.ok(product.equalsApprox(steps, 1e-12));
```
**Out[7]=**
```text
true
```

`makeRotationFromQuaternion` gives the matrix of the same rotation, and `setFromRotationMatrix` reads it back.

**In[8]:=**
```ts
const q = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3), 0.9);
const m = new Matrix4().makeRotationFromQuaternion(q);
const v = new Vector3(4, 5, 6);
const logged1 = v.clone().applyMatrix4(m).equalsApprox(v.clone().applyQuaternion(q), 1e-12);
console.log(logged1);
const logged2 = new Quaternion().setFromRotationMatrix(m).equalsApprox(q, 1e-12);
console.log(logged2);
assert.ok(v.clone().applyMatrix4(m).equalsApprox(v.clone().applyQuaternion(q), 1e-12));
assert.ok(new Quaternion().setFromRotationMatrix(m).equalsApprox(q, 1e-12));
```
**Out[8]=**
```text
true
true
```

For a unit quaternion the conjugate is the inverse. For another length only `invert` is correct.

**In[9]:=**
```ts
const q = new Quaternion(0, 0, 0, 2);
const logged1 = q.clone().multiply(q.clone().invert()).toArray();
console.log(logged1);
const logged2 = q.clone().multiply(q.clone().conjugate()).toArray();
console.log(logged2);
assert.equal(q.clone().multiply(q.clone().invert()).equals(new Quaternion(0, 0, 0, 1)), true);
assert.equal(q.clone().multiply(q.clone().conjugate()).equals(new Quaternion(0, 0, 0, 4)), true);
```
**Out[9]=**
```text
[0,0,0,1]
[0,0,0,4]
```

The component order is (x, y, z, w): the fourth argument is the scalar part. A positive quarter turn about +Y is `(0, sin(π/4), 0, cos(π/4))`.

**In[10]:=**
```ts
console.log(new Quaternion(1, 2, 3, 4).w);
const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
console.log(q.toArray().map((c) => c.toFixed(4)).join(' '));
assert.equal(new Quaternion(1, 2, 3, 4).w, 4);
[0, Math.sin(Math.PI / 4), 0, Math.cos(Math.PI / 4)].forEach((c, i) => assert.ok(Math.abs(q.toArray()[i] - c) < 1e-6));
```
**Out[10]=**
```text
4
0.0000 0.7071 0.0000 0.7071
```

### Possible Issues

`q` and `-q` are the same rotation, but `equals` treats them as different.

**In[11]:=**
```ts
const q = new Quaternion(0, 1, 0, 0);
const negative = new Quaternion(0, -1, 0, 0);
console.log(q.equals(negative), q.equalsApprox(negative), q.angleTo(negative));
assert.equal(q.equals(negative), false);
assert.equal(q.equalsApprox(negative), true);
assert.equal(q.angleTo(negative), 0);
```
**Out[11]=**
```text
false true 0
```

`slerp` takes the shortest arc, so at `t = 1` the result can be `-target` instead of `target`.

**In[12]:=**
```ts
const target = new Quaternion(0, 0, 0.6, -0.8);
const q = new Quaternion().slerp(target, 1);
console.log(q.toArray().map((c) => c.toFixed(3)).join(' '), q.equalsApprox(target));
assert.ok(q.equalsApprox(new Quaternion(0, 0, -0.6, 0.8)));
assert.ok(Math.abs(q.z - -0.6) < 1e-6 && Math.abs(q.w - 0.8) < 1e-6);
```
**Out[12]=**
```text
0.000 0.000 -0.600 0.800 true
```

A degenerate look direction leaves the previous rotation in place without an error. Here `up` is exactly parallel to `direction`.

**In[13]:=**
```ts
const q = new Quaternion(0, 1, 0, 0);
q.setFromLookDirection(new Vector3(0, 1, 0), new Vector3(0, 1, 0));
console.log(q.toArray());
assert.deepEqual(q.toArray(), [0, 1, 0, 0]);
```
**Out[13]=**
```text
[0,1,0,0]
```

An `up` vector that is not finite, or is large enough to overflow when squared, is not always rejected. `setFromLookDirection` can then write `NaN` or a quaternion that does not have unit length, and it runs the hook. Give it an `up` vector of ordinary size.

**In[14]:=**
```ts
const q = new Quaternion();
let calls = 0;
q.onChanged = () => {
  calls += 1;
};
q.setFromLookDirection(new Vector3(-0.6, 0, -0.8), new Vector3(0, Infinity, 0));
console.log(q.toArray().map(String).join(' '), calls);
q.setFromLookDirection(new Vector3(0, 0, -1), new Vector3(0, 1e200, 0));
console.log(q.length().toFixed(4), calls);
const check = new Quaternion();
check.setFromLookDirection(new Vector3(-0.6, 0, -0.8), new Vector3(0, Infinity, 0));
assert.deepEqual(check.toArray(), [NaN, NaN, NaN, NaN]);
check.setFromLookDirection(new Vector3(0, 0, -1), new Vector3(0, 1e200, 0));
assert.equal(check.length().toFixed(4), "0.7071");
assert.equal(calls, 2);
```
**Out[14]=**
```text
NaN NaN NaN NaN 1
0.7071 2
```

`setFromRotationMatrix` needs a pure rotation. A scaled matrix gives a quaternion that does not have unit length; use `Matrix4.decompose` for it.

**In[15]:=**
```ts
const m = new Matrix4().makeScale(2, 2, 2);
const logged1 = new Quaternion().setFromRotationMatrix(m).length().toFixed(4);
console.log(logged1);
const rotation = new Quaternion();
m.decompose(new Vector3(), rotation, new Vector3());
console.log(rotation.length());
assert.equal(new Quaternion().setFromRotationMatrix(m).length().toFixed(4), "1.3229");
assert.equal(rotation.length(), 1);
```
**Out[15]=**
```text
1.3229
1
```

`rotateTowards` limits only the largest step. A negative step turns away from the target.

**In[16]:=**
```ts
const target = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
const logged1 = new Quaternion().rotateTowards(target, -0.5).angleTo(target).toFixed(3);
console.log(logged1);
assert.ok(Math.abs(new Quaternion().rotateTowards(target, -0.5).angleTo(target) - 1.5) < 1e-6);
```
**Out[16]=**
```text
1.500
```

Parallel vectors are rejected only when their cross product is exactly zero. These two are parallel on paper, but rounding gives a rotation.

**In[17]:=**
```ts
const q = new Quaternion(0, 1, 0, 0);
q.setFromLookDirection(new Vector3(0.1, 0.2, 0.3), new Vector3(1, 2, 3));
console.log(q.equals(new Quaternion(0, 1, 0, 0)));
assert.equal(q.equals(new Quaternion(0, 1, 0, 0)), false);
```
**Out[17]=**
```text
false
```

An extreme axis length overflows or underflows when it is squared.

**In[18]:=**
```ts
const big = new Quaternion().setFromAxisAngle(new Vector3(1e200, 0, 0), 1);
const small = new Quaternion().setFromAxisAngle(new Vector3(1e-200, 0, 0), 1);
console.log(big.length().toFixed(4), small.toArray());
assert.equal(big.length().toFixed(4), '0.8776');
assert.deepEqual(small.toArray(), [0, 0, 0, 1]);
```
**Out[18]=**
```text
0.8776 [0,0,0,1]
```

## See Also

[`Vector3`](../vectors/Vector3.md) · [`Matrix4`](../matrices/Matrix4.md) · [`EulerOrder`](EulerOrder.md) · [`QuaternionArray`](QuaternionArray.md)

## Reference

- [Public API index](../../../API.md)
- [Rotations category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/quaternion.ts#L120`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/quaternion.ts#L120)

<!-- END GENERATED -->
