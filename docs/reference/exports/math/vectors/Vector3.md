[fourJS Reference](../../index.md) / [Vectors](index.md) / Vector3

# Vector3

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/vector3.ts:27`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/vector3.ts#L27)

**Usage**

```ts
new Vector3(x = 0, y = 0, z = 0)
```

`Vector3` is a mutable vector with the numeric fields `x`, `y` and `z`, used for positions, directions and scales in a right-handed world in which +Y is up.

## Import

```ts
import { Vector3 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Vector3 } from 'fourJS/math';
import { Vector3 } from '@fourjs/math';
```

## Details

- A method that produces a vector writes into the receiver and returns it, so calls can be chained. `clone()` is the only method that constructs another vector; it uses the constructor of the receiver, so a subclass instance gives a subclass instance.
- Scalar queries do not change the vector. These include `dot`, `length`, `lengthSq`, `distanceTo`, `angleTo`, `manhattanLength`, `equals` and `equalsApprox`.
- `set(x, y)` with two arguments keeps the current `z`.
- The operands can be the receiver itself: for components of ordinary size, `v.cross(v)` gives zero, and `v.multiply(v)` squares each component.
- Several names do the same operation: `scale` and `multiplyScalar`, `addScaled` and `addScaledVector`, `distanceToSq` and `distanceToSquared`.
- `applyMatrix4(m)` transforms a point by an affine matrix and ignores the bottom row. `transformDirection(m)` uses only the upper-left 3x3 part and does not normalize the result. `applyProjection(m)` uses the full matrix and divides by `w`; when `w` is 0 the result is `(0, 0, 0)`.
- `applyQuaternion(q)` rotates the vector and assumes that `q` has unit length.
- `normalize()` leaves a zero vector at zero. The test uses the squared length, so a component of about 1.34e154 or more overflows and every finite component becomes 0, and a vector with every component below about 1.57e-162 is left unchanged.
- `setFromSphericalCoords(radius, phi, theta)` measures `phi` from +Y and `theta` from +Z toward +X. `setFromCylindricalCoords(radius, theta, y)` uses the same `theta`. All angles are in radians.
- `angleTo(v)` returns an unsigned angle in radians, and π/2 when either vector is zero.
- `equalsApprox(v, epsilon = 1e-6)` compares each component with an absolute tolerance. `equals` compares exactly.
- `getComponent` and `setComponent` throw `Error: index is out of range: <index>` for an index other than 0, 1 or 2.
- Mutating methods call the optional `onChanged` hook after they write. A direct field write such as `v.x = 1` does not call it, and `copy` and `clone` do not copy it.

### TypeScript signatures

```ts
class Vector3
new Vector3(x?: number, y?: number, z?: number): Vector3
```

## Public Members

<a id="member-isvector3"></a>
- `isVector3: true` — Identifies this vector dimension across realms.
<a id="member-x"></a>
- `x: number` — The X component. The constructor defaults it to 0. `getComponent(0)` reads it. A direct write such as `v.x = 1` does not call `onChanged`.
<a id="member-y"></a>
- `y: number` — The Y component. The constructor defaults it to 0. `getComponent(1)` reads it. A direct write does not call `onChanged`.
<a id="member-z"></a>
- `z: number` — The Z component. The constructor defaults it to 0. `getComponent(2)` reads it. A direct write does not call `onChanged`.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional change hook invoked at the end of every mutator. Engine-internal: owners install it, user code normally leaves it unset. It is intentionally *not* copied by {@link Vector3.copy} or {@link Vector3.clone}.
<a id="member-set"></a>
- `set(x: number, y: number, z?: number): Vector3` — Sets all three components.
<a id="member-copy"></a>
- `copy(v: Vector3): Vector3` — Copies the components of `v` into this vector. The change hook is not copied.
<a id="member-clone"></a>
- `clone(): Vector3` — Passes the components to the same constructor without copying the source change hook. This is the only method that constructs another vector (§7b).
<a id="member-add"></a>
- `add(v: Vector3): Vector3` — Adds `v` component-wise.
<a id="member-sub"></a>
- `sub(v: Vector3): Vector3` — Subtracts `v` component-wise.
<a id="member-scale"></a>
- `scale(s: number): Vector3` — Multiplies every component by the scalar `s`.
<a id="member-multiplyscalar"></a>
- `multiplyScalar(s: number): Vector3` — Multiplies every component by a scalar.
<a id="member-dividescalar"></a>
- `divideScalar(s: number): Vector3` — Divides every component by a scalar.
<a id="member-distancetosquared"></a>
- `distanceToSquared(v: Vector3): number` — Returns the squared Euclidean distance to the other vector.
<a id="member-addscaledvector"></a>
- `addScaledVector(v: Vector3, s: number): Vector3` — Adds a scaled vector component-wise.
<a id="member-dot"></a>
- `dot(v: Vector3): number` — Dot product with `v`. Does not mutate.
<a id="member-cross"></a>
- `cross(v: Vector3): Vector3` — Right-handed cross product, writing `this × v` into the receiver. Both operands are read before the first write, so `a.cross(a)` produces zero.
<a id="member-lengthsq"></a>
- `lengthSq(): number` — Squared length. Preferred over {@link Vector3.length} for comparisons.
<a id="member-length"></a>
- `length(): number` — Euclidean length.
<a id="member-normalize"></a>
- `normalize(): Vector3` — Scales this vector to unit length. Zero-length behaviour (defined here): normalizing a zero-length vector leaves it at `(0, 0, 0)` rather than producing `NaN` or throwing — there is no meaningful direction to pick, and poisoning a hot path with `NaN` is worse than a no-op. The change hook still fires. Range behaviour — the guard below tests the **squared** length, so three ranges leave this vector non-unit and none of them reports an error (measured from a consumer seat, dogfood cycle 10): - **Underflow.** A vector whose squared length rounds to `0` — every component below about `1.57e-162` — takes the zero-length branch and is left unchanged, non-unit. Just above that bound the square is denormal and has lost most of its mantissa, so the result can be as far off as `0.707` in length. - **Overflow.** A component at or above `1.3407807929942597e+154` squares to `Infinity`, so `1 / Math.sqrt(lengthSquared)` is `0` and every component is written as `0`: a large finite vector normalizes to the **zero vector**. - **Non-finite input.** An infinite component gives `NaN` in that slot and `0` in the others. A `NaN` component leaves the vector untouched, because `NaN > 0` is false. The zero-length promise above covers a zero input, not a non-finite one — `normalize()` does produce `NaN` here. Nothing clamps and nothing throws (§85, §61): a hot path that can see such magnitudes scales into range before normalizing.
<a id="member-lerp"></a>
- `lerp(target: Vector3, t: number): Vector3` — Moves this vector toward `target` by the factor `t`, mutating this vector. `t = 0` leaves it unchanged, `t = 1` makes it equal to `target`. Values outside `[0, 1]` extrapolate; no clamping is applied.
<a id="member-equalsapprox"></a>
- `equalsApprox(v: Vector3, epsilon?: number): boolean` — Component-wise approximate equality: true when every component differs by at most `epsilon` (absolute tolerance).
<a id="member-distanceto"></a>
- `distanceTo(v: Vector3): number` — Euclidean distance to `v`; `sqrt` of the squared sum, never `Math.hypot`, so results are bit-stable per runtime. Does not mutate.
<a id="member-distancetosq"></a>
- `distanceToSq(v: Vector3): number` — Squared distance to `v`; preferred over {@link Vector3.distanceTo} for comparisons. Does not mutate.
<a id="member-negate"></a>
- `negate(): Vector3` — Negates every component in place (reverses direction without allocating).
<a id="member-multiply"></a>
- `multiply(v: Vector3): Vector3` — Multiplies by `v` component-wise (Hadamard product), e.g. for non-uniform scale. Alias-safe: `a.multiply(a)` squares.
<a id="member-min"></a>
- `min(v: Vector3): Vector3` — Replaces each component with the smaller of it and the matching component of `v` (AABB min accumulation).
<a id="member-max"></a>
- `max(v: Vector3): Vector3` — Replaces each component with the larger of it and the matching component of `v` (AABB max accumulation).
<a id="member-addscaled"></a>
- `addScaled(v: Vector3, s: number): Vector3` — Adds `v * s` in place (`this += v * s`) — the fused step integrators need, with no temporary vector.
<a id="member-applymatrix4"></a>
- `applyMatrix4(m: Matrix4): Vector3` — Transforms this vector as a **point** by the affine matrix `m`: columns 0-2 plus translation `e[12..14]`. Affine `m` only — the homogeneous row is ignored (use {@link Vector3.applyProjection} for projections). Operands are read into scalars first, so it is alias-safe.
<a id="member-transformdirection"></a>
- `transformDirection(m: Matrix4): Vector3` — Transforms this vector as a **direction** by the upper-left 3x3 of `m` (translation ignored). The result is **not renormalized**: callers such as ray picking need the scaled length to stay meaningful under scale.
<a id="member-applyprojection"></a>
- `applyProjection(m: Matrix4): Vector3` — Transforms this vector as a point by the full homogeneous matrix `m` and divides by `w`. When `w === 0` the result is `(0, 0, 0)` rather than `Infinity`/`NaN`, mirroring the unproject policy in `pick.ts` and `Matrix4.invert`'s refusal of singular input.
<a id="member-setscalar"></a>
- `setScalar(value: number): Vector3` — Sets every component to the same value.
<a id="member-setx"></a>
- `setX(value: number): Vector3` — Sets the x component.
<a id="member-sety"></a>
- `setY(value: number): Vector3` — Sets the y component.
<a id="member-setz"></a>
- `setZ(value: number): Vector3` — Sets the z component.
<a id="member-addscalar"></a>
- `addScalar(value: number): Vector3` — Applies the scalar sum to each component.
<a id="member-addvectors"></a>
- `addVectors(a: Vector3, b: Vector3): Vector3` — Sets this vector to the component-wise sum of the two operands.
<a id="member-subscalar"></a>
- `subScalar(value: number): Vector3` — Applies the scalar difference to each component.
<a id="member-subvectors"></a>
- `subVectors(a: Vector3, b: Vector3): Vector3` — Sets this vector to the component-wise difference of the two operands.
<a id="member-divide"></a>
- `divide(v: Vector3): Vector3` — Divides by the corresponding components of the other vector.
<a id="member-multiplyvectors"></a>
- `multiplyVectors(a: Vector3, b: Vector3): Vector3` — Writes the component-wise product of the two vectors.
<a id="member-clamp"></a>
- `clamp(min: Vector3, max: Vector3): Vector3` — Clamps each component between its corresponding lower and upper bounds.
<a id="member-clampscalar"></a>
- `clampScalar(min: number, max: number): Vector3` — Clamps all components to a common interval.
<a id="member-floor"></a>
- `floor(): Vector3` — Rounds each component down.
<a id="member-ceil"></a>
- `ceil(): Vector3` — Rounds each component up.
<a id="member-round"></a>
- `round(): Vector3` — Rounds each component to its nearest integer.
<a id="member-roundtozero"></a>
- `roundToZero(): Vector3` — Truncates each component toward zero.
<a id="member-manhattanlength"></a>
- `manhattanLength(): number` — Returns the sum of absolute component magnitudes.
<a id="member-manhattandistanceto"></a>
- `manhattanDistanceTo(v: Vector3): number` — Returns the sum of absolute component differences.
<a id="member-angleto"></a>
- `angleTo(v: Vector3): number` — Returns the unsigned angle in radians, or π/2 if either vector is zero.
<a id="member-setlength"></a>
- `setLength(length: number): Vector3` — Scales to the requested Euclidean length. Zero vectors stay zero.
<a id="member-clamplength"></a>
- `clampLength(min: number, max: number): Vector3` — Scales the length into the inclusive interval while preserving direction.
<a id="member-lerpvectors"></a>
- `lerpVectors(a: Vector3, b: Vector3, t: number): Vector3` — Writes the linear interpolation between two vectors. Both inputs may alias this vector.
<a id="member-equals"></a>
- `equals(v: Vector3): boolean` — Compares every component using strict numeric equality.
<a id="member-crossvectors"></a>
- `crossVectors(a: Vector3, b: Vector3): Vector3` — Writes the right-handed cross product of the two operands.
<a id="member-projectonvector"></a>
- `projectOnVector(v: Vector3): Vector3` — Projects onto the supplied vector, returning zero for a zero direction.
<a id="member-projectonplane"></a>
- `projectOnPlane(normal: Vector3): Vector3` — Projects onto the plane through the origin perpendicular to the supplied normal.
<a id="member-reflect"></a>
- `reflect(normal: Vector3): Vector3` — Reflects across a plane through the origin with the supplied unit normal.
<a id="member-getcomponent"></a>
- `getComponent(index: number): number` — Reads a zero-based component and throws for an invalid index.
<a id="member-setcomponent"></a>
- `setComponent(index: number, value: number): Vector3` — Sets a zero-based component and throws for an invalid index.
<a id="member-setfromspherical"></a>
- `setFromSpherical(s: { radius: number; phi: number; theta: number; }): Vector3` — Sets Cartesian coordinates from spherical radius, polar angle and azimuth.
<a id="member-setfromsphericalcoords"></a>
- `setFromSphericalCoords(radius: number, phi: number, theta: number): Vector3` — Converts angles in radians measured from +Y (polar) and +Z toward +X (azimuth).
<a id="member-setfromcylindrical"></a>
- `setFromCylindrical(c: { radius: number; theta: number; y: number; }): Vector3` — Sets Cartesian coordinates from cylindrical radius, azimuth and height.
<a id="member-setfromcylindricalcoords"></a>
- `setFromCylindricalCoords(radius: number, theta: number, y: number): Vector3` — Converts a horizontal radius, azimuth in radians from +Z toward +X, and height.
<a id="member-fromarray"></a>
- `fromArray(array: ArrayLike<number>, offset?: number): Vector3` — Reads consecutive components from an array or typed array.
<a id="member-toarray"></a>
- `toArray(array?: undefined, offset?: number): number[]` — Writes to a supplied array or typed array. Omitting the destination creates a new array.
<a id="member-frombufferattribute"></a>
- `fromBufferAttribute(attribute: { getX(index: number): number; getY(index: number): number; getZ(index: number): number; }, index: number): Vector3` — Reads already-decoded components from one buffer attribute element.
<a id="member-setfrommatrixposition"></a>
- `setFromMatrixPosition(m: Matrix4): Vector3` — Copies the translation column from a homogeneous transform.
<a id="member-applymatrix3"></a>
- `applyMatrix3(m: Matrix3): Vector3` — Applies a column-major linear 3D transform.
<a id="member-applynormalmatrix"></a>
- `applyNormalMatrix(m: Matrix3): Vector3` — Applies a normal matrix and normalizes the transformed normal.
<a id="member-applyquaternion"></a>
- `applyQuaternion(q: Quaternion): Vector3` — Rotates this vector in place with a unit quaternion.
<a id="member-setfrommatrixscale"></a>
- `setFromMatrixScale(m: Matrix4): Vector3` — Reads the lengths of the three basis columns, ignoring translation and handedness.
<a id="member-setfrommatrixcolumn"></a>
- `setFromMatrixColumn(m: Matrix4, index: number): Vector3` — Reads the first three components of a column of a 4×4 matrix.
<a id="member-setfrommatrix3column"></a>
- `setFromMatrix3Column(m: Matrix3, index: number): Vector3` — Reads one column of a 3×3 matrix.
<a id="member-setfromeuler"></a>
- `setFromEuler(e: { x: number; y: number; z: number; }): Vector3` — Stores Euler angle components in radians, independent of rotation order.
<a id="member-setfromcolor"></a>
- `setFromColor(c: { r: number; g: number; b: number; }): Vector3` — Copies RGB channel values into XYZ components without converting color spaces.

## Examples

Additional imports for these examples

```ts
import { Vector3, Matrix4, Quaternion } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Construct a vector, and combine it with another one in place.

**In[1]:=**
```ts
const v = new Vector3(1, 2, 3);
v.add(new Vector3(1, 0, 0)).scale(2);
console.log(v.x, v.y, v.z);
assert.deepEqual(v.toArray(), [4, 4, 6]);
```
**Out[1]=**
```text
4 4 6
```

Length, dot product and right-handed cross product.

**In[2]:=**
```ts
console.log(new Vector3(3, 4, 0).length());
console.log(new Vector3(1, 2, 3).dot(new Vector3(4, 5, 6)));
const logged1 = new Vector3(1, 0, 0).cross(new Vector3(0, 1, 0)).toArray();
console.log(logged1);
assert.equal(new Vector3(3, 4, 0).length(), 5);
assert.equal(new Vector3(1, 2, 3).dot(new Vector3(4, 5, 6)), 32);
assert.deepEqual(new Vector3(1, 0, 0).cross(new Vector3(0, 1, 0)).toArray(), [0, 0, 1]);
```
**Out[2]=**
```text
5
32
[0,0,1]
```

### Scope

Transform the same components as a point and as a direction. Only the point takes the translation.

**In[3]:=**
```ts
const m = new Matrix4().makeTranslation(10, 0, 0).scale(new Vector3(2, 2, 2));
const logged1 = new Vector3(1, 0, 0).applyMatrix4(m).toArray();
console.log(logged1);
const logged2 = new Vector3(1, 0, 0).transformDirection(m).toArray();
console.log(logged2);
assert.deepEqual(new Vector3(1, 0, 0).applyMatrix4(m).toArray(), [12, 0, 0]);
assert.deepEqual(new Vector3(1, 0, 0).transformDirection(m).toArray(), [2, 0, 0]);
```
**Out[3]=**
```text
[12,0,0]
[2,0,0]
```

Rotate a vector with a unit quaternion. A quarter turn about +Z takes +X to +Y.

**In[4]:=**
```ts
const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
const logged1 = new Vector3(1, 0, 0).applyQuaternion(q).toArray().map((c) => Math.round(c));
console.log(logged1);
assert.ok(new Vector3(1, 0, 0).applyQuaternion(q).equalsApprox(new Vector3(0, 1, 0)));
```
**Out[4]=**
```text
[0,1,0]
```

Interpolate, clamp and limit the length.

**In[5]:=**
```ts
const logged1 = new Vector3(0, 0, 0).lerp(new Vector3(10, 20, 30), 0.5).toArray();
console.log(logged1);
const logged2 = new Vector3(-5, 0.5, 5).clampScalar(0, 1).toArray();
console.log(logged2);
const logged3 = new Vector3(0, 0, 10).clampLength(0, 4).toArray();
console.log(logged3);
assert.deepEqual(new Vector3(0, 0, 0).lerp(new Vector3(10, 20, 30), 0.5).toArray(), [5, 10, 15]);
assert.deepEqual(new Vector3(-5, 0.5, 5).clampScalar(0, 1).toArray(), [0, 0.5, 1]);
assert.deepEqual(new Vector3(0, 0, 10).clampLength(0, 4).toArray(), [0, 0, 4]);
```
**Out[5]=**
```text
[5,10,15]
[0,0.5,1]
[0,0,4]
```

Convert from spherical coordinates. The azimuth goes from +Z toward +X.

**In[6]:=**
```ts
const show = (v) => v.toArray().map((c) => Math.abs(c).toFixed(3)).join(' ');
const logged1 = show(new Vector3().setFromSphericalCoords(2, 0, 0));
console.log(logged1);
const logged2 = show(new Vector3().setFromSphericalCoords(2, Math.PI / 2, 0));
console.log(logged2);
const logged3 = show(new Vector3().setFromSphericalCoords(2, Math.PI / 2, Math.PI / 2));
console.log(logged3);
const at = (phi, theta) => new Vector3().setFromSphericalCoords(2, phi, theta);
assert.ok(at(0, 0).equalsApprox(new Vector3(0, 2, 0)));
assert.ok(at(Math.PI / 2, 0).equalsApprox(new Vector3(0, 0, 2)));
assert.ok(at(Math.PI / 2, Math.PI / 2).equalsApprox(new Vector3(2, 0, 0)));
```
**Out[6]=**
```text
0.000 2.000 0.000
0.000 0.000 2.000
2.000 0.000 0.000
```

Read and write packed storage, and iterate over the components.

**In[7]:=**
```ts
const packed = new Float32Array(6);
new Vector3(1, 2, 3).toArray(packed, 3);
console.log(packed);
const logged1 = [...new Vector3().fromArray(packed, 3)];
console.log(logged1);
assert.deepEqual(Array.from(packed), [0, 0, 0, 1, 2, 3]);
assert.deepEqual([...new Vector3().fromArray(packed, 3)], [1, 2, 3]);
```
**Out[7]=**
```text
[0,0,0,1,2,3]
[1,2,3]
```

### Properties and Relations

Methods return the receiver. Use `clone` to keep the original.

**In[8]:=**
```ts
const a = new Vector3(1, 1, 1);
const b = a.clone().scale(3);
const scaled = a.scale(2);
const logged1 = scaled === a;
const logged2 = a.toArray();
const logged3 = b.toArray();
console.log(logged1, logged2, logged3);
assert.deepEqual(a.toArray(), [2, 2, 2]);
assert.deepEqual(b.toArray(), [3, 3, 3]);
```
**Out[8]=**
```text
true [2,2,2] [3,3,3]
```

A cross product is perpendicular to both operands.

**In[9]:=**
```ts
const a = new Vector3(1, 2, 3);
const b = new Vector3(-2, 0, 5);
const n = a.clone().cross(b);
console.log(n.toArray(), n.dot(a), n.dot(b));
assert.deepEqual(n.toArray(), [10, -11, 4]);
assert.equal(n.dot(a), 0);
assert.equal(n.dot(b), 0);
```
**Out[9]=**
```text
[10,-11,4] 0 0
```

The projections on a vector and on the plane perpendicular to it add up to the original.

**In[10]:=**
```ts
const v = new Vector3(3, 4, 5);
const up = new Vector3(0, 2, 0);
const along = v.clone().projectOnVector(up);
const across = v.clone().projectOnPlane(up);
const logged1 = along.toArray();
const logged2 = across.toArray();
const logged3 = along.clone().add(across).equals(v);
console.log(logged1, logged2, logged3);
assert.deepEqual(v.clone().projectOnVector(up).toArray(), [0, 4, 0]);
assert.deepEqual(across.toArray(), [3, 0, 5]);
assert.ok(along.clone().add(across).equals(v));
assert.deepEqual(along.toArray(), [0, 4, 0]);
```
**Out[10]=**
```text
[0,4,0] [3,0,5] true
```

`onChanged` runs once for each mutating method, but not for a direct field write.

**In[11]:=**
```ts
const v = new Vector3(0, 3, 0);
let calls = 0;
v.onChanged = () => {
  calls += 1;
};
v.normalize();
v.set(1, 2, 3);
v.x = 9;
const logged1 = calls;
const logged2 = v.clone().onChanged === undefined;
console.log(logged1, logged2);
assert.equal(calls, 2);
assert.equal(v.clone().onChanged, undefined);
```
**Out[11]=**
```text
2 true
```

### Possible Issues

Methods change the receiver. An expression such as `a.sub(b)` does not leave `a` as it was.

**In[12]:=**
```ts
const a = new Vector3(5, 5, 5);
const b = new Vector3(1, 2, 3);
const distance = a.sub(b).length();
console.log(distance.toFixed(4), a.toArray());
assert.equal(distance.toFixed(4), "5.3852");
assert.deepEqual(a.toArray(), [4, 3, 2]);
```
**Out[12]=**
```text
5.3852 [4,3,2]
```

`normalize` does not always give a unit vector. A zero vector stays zero, and a very large vector overflows to zero.

**In[13]:=**
```ts
const logged1 = new Vector3(0, 0, 0).normalize().toArray();
console.log(logged1);
const logged2 = new Vector3(1e200, 0, 0).normalize().toArray();
console.log(logged2);
assert.deepEqual(new Vector3(0, 0, 0).normalize().toArray(), [0, 0, 0]);
assert.deepEqual(new Vector3(1e200, 0, 0).normalize().toArray(), [0, 0, 0]);
```
**Out[13]=**
```text
[0,0,0]
[0,0,0]
```

`divideScalar` multiplies by the reciprocal, so an exact quotient can have a rounding error. Division by zero does not throw.

**In[14]:=**
```ts
const logged1 = new Vector3(49, 0, 0).divideScalar(49).x;
console.log(logged1);
const logged2 = new Vector3(1, 0, 0).divideScalar(0).toArray().map(String).join(' ');
console.log(logged2);
assert.equal(new Vector3(49, 0, 0).divideScalar(49).x, 0.9999999999999999);
assert.deepEqual(new Vector3(1, 0, 0).divideScalar(0).toArray(), [Infinity, NaN, NaN]);
```
**Out[14]=**
```text
0.9999999999999999
Infinity NaN NaN
```

`applyMatrix4` does not do a perspective divide. Use `applyProjection` for a projection matrix.

**In[15]:=**
```ts
const projection = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3);
const logged1 = new Vector3(0, 0, -3).applyMatrix4(projection).z;
console.log(logged1);
const logged2 = new Vector3(0, 0, -3).applyProjection(projection).z;
console.log(logged2);
assert.equal(new Vector3(0, 0, -3).applyMatrix4(projection).z, 3);
assert.equal(new Vector3(0, 0, -3).applyProjection(projection).z, 1);
```
**Out[15]=**
```text
3
1
```

An index other than 0, 1 or 2 throws.

**In[16]:=**
```ts
try {
  new Vector3().getComponent(3);
} catch (e) {
  console.log(e.name + ': ' + e.message);
}
assert.throws(() => new Vector3().getComponent(3), { name: "Error", message: "index is out of range: 3" });
```
**Out[16]=**
```text
Error: index is out of range: 3
```

## See Also

[`Quaternion`](../rotations/Quaternion.md) · [`Matrix4`](../matrices/Matrix4.md) · [`ColorRGB`](../color/ColorRGB.md)

## Reference

- [Public API index](../../../API.md)
- [Vectors category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/vector3.ts#L27`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/vector3.ts#L27)

<!-- END GENERATED -->
