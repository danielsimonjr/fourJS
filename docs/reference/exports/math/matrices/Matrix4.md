[fourJS Reference](../../index.md) / [Matrices](index.md) / Matrix4

# Matrix4

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/matrix4.ts:77`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L77)

**Usage**

```ts
new Matrix4(n11?, n12?, ..., n44?)
```

`Matrix4` is a mutable 4x4 matrix, stored in column-major order in a `Float64Array` of 16 elements, that represents affine transforms and camera projections.

## Import

```ts
import { Matrix4 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Matrix4 } from 'fourJS/math';
import { Matrix4 } from '@fourjs/math';
```

## Details

- The constructor without arguments gives the identity. With 16 arguments it reads them in row-major order, as `set` does. Any other number of arguments is ignored and gives the identity.
- `elements[column * 4 + row]` is the storage order. The translation of an affine transform is in `elements[12]`, `elements[13]` and `elements[14]`. The array object is never replaced; only its contents change.
- `set` and the constructor take row-major arguments, in the order in which a matrix is written on paper. `fromArray`, `toArray` and `elements` use column-major order.
- Methods that produce a matrix write into the receiver and return it. `clone()` allocates a new `Matrix4`, and `toArray()` allocates an array when no target is given.
- `a.multiply(b)` sets `a` to `a * b`, so the combined transform applies `b` first. `a.premultiply(b)` sets `a` to `b * a`. An operand can be the receiver.
- `compose(position, rotation, scale, pivot)` builds a transform that rotates and scales about `pivot` and then translates by `position`. The rotation must have unit length, and `pivot` defaults to the origin.
- `decompose(outPosition, outRotation, outScale, signedScale = false)` writes into three objects that the caller owns. It cannot recover a pivot. Scales are read as positive unless `signedScale` is true, which puts a reflection on the X scale. A zero scale gives the identity rotation.
- `invert()` inverts a matrix whose computed determinant is not 0, including a projection. If the computed determinant is exactly 0, which also occurs when the determinant of a very small matrix underflows, the matrix does not change and the `onChanged` hook does not run.
- `setPerspective(fovY, aspect, near, far, depthRange)` and `setOrthographic(left, right, bottom, top, near, far, depthRange)` replace every element. The camera looks along -Z, `fovY` is the full vertical angle in radians, and `near` and `far` are distances in front of the camera, not Z coordinates. The perspective forms accept `Infinity` for `far`.
- `makePerspective` and `makeOrthographic` take `top` before `bottom`, and a numeric coordinate system instead of a `DepthRange`. `setPerspectiveFrustum` and `setOrthographic` take `bottom` before `top`.
- `lookAt(eye, target, up)` writes only the three orientation columns and keeps the translation. The -Z axis points from `eye` to `target`.
- Projection bounds are not validated: a degenerate projection gives non-finite or meaningless elements instead of an error. The one check is in `makePerspective` and `makeOrthographic`, which throw a `RangeError` for an unknown coordinate system unless `reversedDepth` is true.
- Mutating methods call the optional `onChanged` hook once, after the last write. A direct write to `elements` does not call it.
- Rotation conventions: the world is right-handed with +Y up. `makeRotationX`, `makeRotationY`, `makeRotationZ` and `makeRotationAxis` take radians, and a positive angle is counter-clockwise when you look down the axis toward the origin. `compose`, `makeRotationFromQuaternion` and `decompose` use quaternion components in (x, y, z, w) order, not (w, x, y, z). `makeRotationFromEuler` takes intrinsic Euler angles in radians in the order that its `order` field gives.

### TypeScript signatures

```ts
class Matrix4
new Matrix4(...rows: [] | Parameters<Matrix4["set"]>): Matrix4
```

## Public Members

<a id="member-elements"></a>
- `readonly elements: Float64Array<ArrayBufferLike>` — The sixteen elements in column-major order. The array itself is never replaced, so views taken by a renderer stay valid for the matrix's lifetime; only its contents change.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional change hook invoked at the end of every mutator that actually writes elements. Engine-internal: owners install it, user code normally leaves it unset. It is intentionally *not* copied by {@link Matrix4.copy} or {@link Matrix4.clone}.
<a id="member-ismatrix4"></a>
- `isMatrix4: true` — Identifies this matrix to consumers across module boundaries.
<a id="member-setfrommatrix3"></a>
- `setFromMatrix3(m: Matrix3): Matrix4` — Embeds the supplied linear transformation in homogeneous coordinates.
<a id="member-setposition"></a>
- `setPosition(position: Vector3): Matrix4` — Replaces the translation column and preserves all other elements.
<a id="member-copyposition"></a>
- `copyPosition(m: Matrix4): Matrix4` — Copies only the translation from the supplied matrix.
<a id="member-maketranslation"></a>
- `makeTranslation(offset: Vector3): Matrix4` — Builds a homogeneous translation matrix.
<a id="member-makescale"></a>
- `makeScale(x: number, y: number, z: number): Matrix4` — Builds a diagonal scale matrix.
<a id="member-makeshear"></a>
- `makeShear(xy: number, xz: number, yx: number, yz: number, zx: number, zy: number): Matrix4` — Builds a shear matrix from the six axis contributions.
<a id="member-makebasis"></a>
- `makeBasis(x: Vector3, y: Vector3, z: Vector3): Matrix4` — Builds a transform whose columns are the three supplied basis vectors.
<a id="member-getmaxscaleonaxis"></a>
- `getMaxScaleOnAxis(): number` — Returns the largest length among the first three axis columns.
<a id="member-makerotationx"></a>
- `makeRotationX(angle: number): Matrix4` — Builds a right-handed rotation about the X axis in radians.
<a id="member-makerotationy"></a>
- `makeRotationY(angle: number): Matrix4` — Builds a right-handed rotation about the Y axis in radians.
<a id="member-makerotationz"></a>
- `makeRotationZ(angle: number): Matrix4` — Builds a right-handed rotation about the Z axis in radians.
<a id="member-toarray"></a>
- `toArray(): number[]` — Writes column-major elements into an optional target at the given offset.
<a id="member-determinantaffine"></a>
- `determinantAffine(): number` — Determinant of the upper-left linear 3×3 transformation.
<a id="member-extractbasis"></a>
- `extractBasis(xAxis: Vector3, yAxis: Vector3, zAxis: Vector3): Matrix4` — Writes the basis columns, using the canonical axes for a singular transform.
<a id="member-extractrotation"></a>
- `extractRotation(m: Matrix4): Matrix4` — Normalizes the linear basis columns, using identity for a singular transform.
<a id="member-scale"></a>
- `scale(factors: Vector3): Matrix4` — Right-multiplies by a scale, preserving the translation column.
<a id="member-makerotationaxis"></a>
- `makeRotationAxis(axis: Vector3, angle: number): Matrix4` — Builds a rotation about a unit axis using Rodrigues' formula.
<a id="member-makerotationfromquaternion"></a>
- `makeRotationFromQuaternion(q: Quaternion): Matrix4` — Builds the rotation represented by a unit quaternion.
<a id="member-makerotationfromeuler"></a>
- `makeRotationFromEuler(euler: Parameters<Quaternion["setFromEuler"]>[0]): Matrix4` — Builds the rotation represented by intrinsic Euler angles in radians.
<a id="member-lookat"></a>
- `lookAt(eye: Vector3, target: Vector3, up: Vector3): Matrix4` — Sets the three orientation columns so the negative Z axis faces the target.
<a id="member-makeperspective"></a>
- `makePerspective(left: number, right: number, top: number, bottom: number, near: number, far: number, coordinateSystem?: number, reversedDepth?: boolean): Matrix4` — Builds an off-center perspective projection. A positive infinite far plane keeps arbitrarily distant geometry visible.
<a id="member-setperspectivefrustum"></a>
- `setPerspectiveFrustum(left: number, right: number, bottom: number, top: number, near: number, far: number, depthRange?: DepthRange): Matrix4` — Builds an off-center perspective frustum in the renderer's clip-depth convention.
<a id="member-makeorthographic"></a>
- `makeOrthographic(left: number, right: number, top: number, bottom: number, near: number, far: number, coordinateSystem?: number, reversedDepth?: boolean): Matrix4` — Builds an orthographic projection with configurable depth convention.
<a id="member-set"></a>
- `set(n11: number, n12: number, n13: number, n14: number, n21: number, n22: number, n23: number, n24: number, n31: number, n32: number, n33: number, n34: number, n41: number, n42: number, n43: number, n44: number): Matrix4` — Sets all elements in row-major argument order.
<a id="member-multiplyscalar"></a>
- `multiplyScalar(scalar: number): Matrix4` — Multiplies every element by the scalar.
<a id="member-equals"></a>
- `equals(m: Matrix4): boolean` — Returns whether every corresponding element is exactly equal.
<a id="member-identity"></a>
- `identity(): Matrix4` — Resets this matrix to the identity.
<a id="member-copy"></a>
- `copy(m: Matrix4): Matrix4` — Copies the elements of `m` into this matrix. The change hook is not copied.
<a id="member-fromarray"></a>
- `fromArray(values: ArrayLike<number>, offset?: number): Matrix4` — Reads sixteen **column-major** elements starting at `offset`. This is the inverse of reading {@link Matrix4.elements} and the entry point used by serialization (§79), by `matrixAutoUpdate = false` authoring (§7), and by tests that build matrices from raw numbers.
<a id="member-clone"></a>
- `clone(): Matrix4` — Allocates a new matrix with the same elements. The clone has no change hook. This is the only allocating method on the type (§7b).
<a id="member-multiply"></a>
- `multiply(m: Matrix4): Matrix4` — Matrix product `this = this * m` — this matrix is the left operand, so the combined transform applies `m` first and this matrix second (the same ordering as `Quaternion.multiply`, and the ordering the §7 composition formula is written in). Aliasing-safe: `m` may be `this`.
<a id="member-premultiply"></a>
- `premultiply(m: Matrix4): Matrix4` — Left-multiplies this matrix by the supplied matrix.
<a id="member-multiplymatrices"></a>
- `multiplyMatrices(left: Matrix4, right: Matrix4): Matrix4` — Replaces this matrix with left times right. Either input may be the receiver.
<a id="member-determinant"></a>
- `determinant(): number` — Determinant of this matrix. Does not mutate and does not allocate.
<a id="member-invert"></a>
- `invert(): Matrix4` — Inverts this matrix in place (general inverse via the adjugate — no assumption that the matrix is affine, orthogonal, or uniformly scaled, so it also inverts projection matrices, §47's `inverseProjectionMatrix`). Singular behaviour (defined here, plan §1 rule 12): a matrix whose determinant is exactly `0` has no inverse, so this method **leaves the elements unchanged, returns `this`, and does not fire the change hook** — the hook reports a change, and nothing changed. Callers that must distinguish "inverted" from "left alone" check `m.determinant() !== 0` first. Resetting to the identity was rejected: it silently substitutes a different, plausible-looking transform for the failure, which is the hardest kind of bug to trace. Throwing was rejected because inversion sits on per-frame paths (§43, §47) where an exception would take down the frame. A *nearly* singular matrix still inverts, producing large elements; this method deliberately applies no epsilon, since the right threshold depends on the caller's units (§40).
<a id="member-compose"></a>
- `compose(position: Vector3, rotation: Quaternion, scale: Vector3, pivot?: Vector3): Matrix4` — Sets this matrix to the §7 local transform `T · Tp · R · S · Tp⁻¹`: translate by `position`, then rotate and scale **about `pivot`**. The pivot therefore affects rotation and scale but not `position` — a node at `position` with any pivot still has its pivot point at `position`. Expanding the product, the upper-left 3×3 block is exactly `R · S` (the rotation columns scaled by `scale.x/y/z`) and the translation column is ```text position + (I − R · S) · pivot ``` which is how the formula is evaluated here — one pass over raw scalars, no intermediate matrices and no allocation. `rotation` is assumed unit length (§7b); a non-unit quaternion scales the result by its squared length. All four inputs are required: `pivot` has no default because §7 makes it a first-class field of `Transform`, and an implicit zero would quietly hide a caller that forgot to pass it. Pass a zero vector for "no pivot".
<a id="member-decompose"></a>
- `decompose(outPosition: Vector3, outRotation: Quaternion, outScale: Vector3, signedScale?: boolean): Matrix4` — Splits this matrix into translation, rotation, and scale, writing each into the corresponding **required** out object (plan D7) and returning `this`. This matrix is not modified and its own change hook does not fire; each out object is written through a single `set(...)`, so each of their hooks fires exactly once. Two documented limitations, both inherent rather than implementation shortcuts: - **Pivot is not recovered.** `compose` folds the pivot into the translation column, and infinitely many `(position, pivot)` pairs produce the same matrix. `outPosition` therefore receives the *composed* translation `position + (I − R · S) · pivot`, which equals `position` exactly when the pivot is zero. Round-tripping a transform means keeping the pivot alongside the matrix (§7 keeps it on `Transform`). - **Scale is assumed positive.** Column lengths are magnitudes, so a negative (mirroring) scale reads back as positive with the mirror folded into the returned rotation — which is then not the rotation that was composed. Mirrored transforms cannot be decomposed unambiguously by any method; keep the authored values if you need them back. A zero scale component collapses a column, leaving no direction to recover: `outRotation` is set to the identity rather than `NaN` (defined here — the same "no-op beats poisoning the frame" reasoning as `Quaternion.normalize`). Shear (a non-orthogonal upper-left block) is not detected; the returned rotation is then the closest thing the column-normalization produces. Set signedScale to recover a reflection on the X scale and a proper rotation.
<a id="member-setperspective"></a>
- `setPerspective(fovYRadians: number, aspect: number, near: number, far: number, depthRange?: DepthRange): Matrix4` — Sets this matrix to a right-handed perspective projection (plan D8, §47). The camera looks down its own **−Z** axis with +Y up (§7a), so `near` and `far` are positive *distances* in front of the camera, not Z coordinates: `0 < near < far`. Use `Infinity` for a perspective view with no far clip. `fovYRadians` is the full vertical field of view in radians (§7a — there is no degree overload) and `aspect` is width ÷ height. The name says `set` because this **overwrites every element** rather than post-multiplying — the same reason `identity()` is a mutator, and the reason it is not called `perspective()`. `depthRange` selects the backend's clip-space depth convention and defaults to `"negative-one-to-one"` (WebGL 2, §120); WebGPU passes `"zero-to-one"`. Nothing above this method ever sees the difference (§7a). Degenerate arguments (`near === far`, `aspect === 0`, a field of view at or beyond π) produce non-finite or meaningless elements rather than throwing: the math package validates nothing, and camera types (§47) are the layer that reports configuration errors.
<a id="member-setorthographic"></a>
- `setOrthographic(left: number, right: number, bottom: number, top: number, near: number, far: number, depthRange?: DepthRange): Matrix4` — Sets this matrix to a right-handed orthographic projection (plan D8, §47). `left/right/bottom/top` bound the view volume in camera space with +Y up (§7a); the camera looks down its own **−Z** axis, so `near` and `far` are positive *distances* in front of the camera, not Z coordinates. The name says `set` because this **overwrites every element** rather than post-multiplying — see {@link Matrix4.setPerspective}. `depthRange` selects the backend's clip-space depth convention and defaults to `"negative-one-to-one"` (WebGL 2, §120); WebGPU passes `"zero-to-one"`. A degenerate box (`right === left`, `top === bottom`, `far === near`) produces non-finite elements rather than throwing — see {@link Matrix4.setPerspective}.
<a id="member-transpose"></a>
- `transpose(): Matrix4` — Transposes this matrix in place: the diagonal stays, the six off-diagonal pairs swap. Fires the change hook once, after the last write.
<a id="member-equalsapprox"></a>
- `equalsApprox(m: Matrix4, epsilon?: number): boolean` — Element-wise approximate equality over all sixteen elements (absolute `epsilon`).

## Examples

Additional imports for these examples

```ts
import { Matrix4, Vector3, Quaternion, WebGPUCoordinateSystem } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

A new matrix is the identity. A translation is in elements 12 to 14.

**In[1]:=**
```ts
console.log(new Matrix4().toArray());
const logged1 = new Matrix4().makeTranslation(5, 6, 7).toArray();
console.log(logged1);
assert.deepEqual(new Matrix4().toArray(), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
assert.deepEqual(new Matrix4().makeTranslation(5, 6, 7).toArray().slice(12, 15), [5, 6, 7]);
```
**Out[1]=**
```text
[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
[1,0,0,0,0,1,0,0,0,0,1,0,5,6,7,1]
```

Compose a transform from a position, a rotation and a scale, and apply it to a point.

**In[2]:=**
```ts
const m = new Matrix4().compose(
  new Vector3(10, 0, 0),
  new Quaternion(),
  new Vector3(2, 2, 2),
);
const logged1 = new Vector3(1, 1, 1).applyMatrix4(m).toArray();
console.log(logged1);
assert.deepEqual(new Vector3(1, 1, 1).applyMatrix4(m).toArray(), [12, 2, 2]);
```
**Out[2]=**
```text
[12,2,2]
```

### Scope

Scale about a pivot. The pivot point keeps its place.

**In[3]:=**
```ts
const pivot = new Vector3(1, 0, 0);
const m = new Matrix4().compose(new Vector3(), new Quaternion(), new Vector3(3, 3, 3), pivot);
const logged1 = new Vector3(1, 0, 0).applyMatrix4(m).toArray();
console.log(logged1);
const logged2 = new Vector3(2, 0, 0).applyMatrix4(m).toArray();
console.log(logged2);
assert.deepEqual(new Vector3(1, 0, 0).applyMatrix4(m).toArray(), [1, 0, 0]);
assert.deepEqual(new Vector3(2, 0, 0).applyMatrix4(m).toArray(), [4, 0, 0]);
```
**Out[3]=**
```text
[1,0,0]
[4,0,0]
```

Split a transform into a position, a rotation and a scale.

**In[4]:=**
```ts
const position = new Vector3();
const rotation = new Quaternion();
const scale = new Vector3();
new Matrix4().makeTranslation(1, 2, 3).scale(new Vector3(4, 5, 6)).decompose(position, rotation, scale);
console.log(position.toArray(), rotation.toArray(), scale.toArray());
assert.deepEqual(position.toArray(), [1, 2, 3]);
assert.ok(rotation.equals(new Quaternion(0, 0, 0, 1)));
assert.deepEqual(scale.toArray(), [4, 5, 6]);
```
**Out[4]=**
```text
[1,2,3] [0,0,0,1] [4,5,6]
```

Build a perspective projection. With the default depth range, the near plane maps to -1 and the far plane to 1.

**In[5]:=**
```ts
const m = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3);
const logged1 = new Vector3(0, 0, -1).applyProjection(m).z;
console.log(logged1);
const logged2 = new Vector3(0, 0, -3).applyProjection(m).z;
console.log(logged2);
assert.equal(new Vector3(0, 0, -1).applyProjection(m).z, -1);
assert.equal(new Vector3(0, 0, -3).applyProjection(m).z, 1);
```
**Out[5]=**
```text
-1
1
```

A perspective projection can have an infinite far distance.

**In[6]:=**
```ts
const m = new Matrix4().setPerspective(Math.PI / 2, 1, 1, Infinity, 'zero-to-one');
console.log(m.elements[10], m.elements[14]);
assert.equal(m.elements[10], -1);
assert.equal(m.elements[14], -1);
```
**Out[6]=**
```text
-1 -1
```

Check the rotation conventions. A quarter turn about +Y takes +X to -Z, and a quaternion is given in (x, y, z, w) order.

**In[7]:=**
```ts
const x = new Vector3(1, 0, 0);
const aboutY = new Matrix4().makeRotationY(Math.PI / 2);
const half = Math.SQRT1_2;
const fromQuaternion = new Matrix4().makeRotationFromQuaternion(new Quaternion(0, half, 0, half));
const logged1 = x.clone().applyMatrix4(aboutY).equalsApprox(new Vector3(0, 0, -1));
const logged2 = aboutY.equalsApprox(fromQuaternion);
console.log(logged1, logged2);
assert.ok(x.clone().applyMatrix4(aboutY).equalsApprox(new Vector3(0, 0, -1)));
assert.ok(aboutY.equalsApprox(fromQuaternion));
assert.ok(new Vector3(0, 1, 0).applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2)).equalsApprox(new Vector3(0, 0, 1)));
assert.ok(x.clone().applyMatrix4(new Matrix4().makeRotationZ(Math.PI / 2)).equalsApprox(new Vector3(0, 1, 0)));
```
**Out[7]=**
```text
true true
```

### Properties and Relations

In a product, the right operand applies first.

**In[8]:=**
```ts
const translate = new Matrix4().makeTranslation(1, 0, 0);
const scale = new Matrix4().makeScale(2, 2, 2);
const p = () => new Vector3(1, 0, 0);
const logged1 = p().applyMatrix4(translate.clone().multiply(scale)).x;
console.log(logged1);
const logged2 = p().applyMatrix4(translate.clone().premultiply(scale)).x;
console.log(logged2);
assert.equal(p().applyMatrix4(translate.clone().multiply(scale)).x, 3);
assert.equal(p().applyMatrix4(translate.clone().premultiply(scale)).x, 4);
```
**Out[8]=**
```text
3
4
```

A matrix multiplied by its inverse is the identity.

**In[9]:=**
```ts
const m = new Matrix4().makeRotationY(0.3).setPosition(1, 2, 3);
const inverse = m.clone().invert();
const product = m.clone().multiply(inverse);
const logged1 = product.equalsApprox(new Matrix4(), 1e-12);
console.log(logged1);
assert.ok(product.equalsApprox(new Matrix4(), 1e-12));
```
**Out[9]=**
```text
true
```

The determinant of a scale is the product of its factors. It is negative for a reflection.

**In[10]:=**
```ts
const logged1 = new Matrix4().makeScale(2, 3, 4).determinant();
console.log(logged1);
const logged2 = new Matrix4().makeScale(-1, 1, 1).determinant();
console.log(logged2);
assert.equal(new Matrix4().makeScale(2, 3, 4).determinant(), 24);
assert.equal(new Matrix4().makeScale(-1, 1, 1).determinant(), -1);
```
**Out[10]=**
```text
24
-1
```

`makePerspective` with a coordinate system equals `setPerspectiveFrustum` with the matching depth range.

**In[11]:=**
```ts
const a = new Matrix4().makePerspective(-1, 1, 2, -2, 1, 10, WebGPUCoordinateSystem);
const b = new Matrix4().setPerspectiveFrustum(-1, 1, -2, 2, 1, 10, 'zero-to-one');
console.log(a.equals(b));
assert.ok(a.equals(b));
```
**Out[11]=**
```text
true
```

### Possible Issues

`set` reads rows, but `fromArray` reads columns. The same 16 numbers give transposed matrices.

**In[12]:=**
```ts
const n = [1, 0, 0, 5, 0, 1, 0, 6, 0, 0, 1, 7, 0, 0, 0, 1];
const rows = new Matrix4().set(...n);
const columns = new Matrix4().fromArray(n);
const logged1 = new Vector3().applyMatrix4(rows).toArray();
console.log(logged1);
const logged2 = new Vector3().applyMatrix4(columns).toArray();
const logged3 = columns.clone().transpose().equals(rows);
console.log(logged2, logged3);
assert.deepEqual(new Vector3().applyMatrix4(rows).toArray(), [5, 6, 7]);
assert.deepEqual(new Vector3().applyMatrix4(new Matrix4().fromArray(n)).toArray(), [0, 0, 0]);
assert.ok(columns.clone().transpose().equals(rows));
assert.ok(!columns.equals(rows));
```
**Out[12]=**
```text
[5,6,7]
[0,0,0] true
```

A singular matrix does not invert, and no error is reported. Test the determinant first.

**In[13]:=**
```ts
const flat = new Matrix4().makeScale(1, 0, 1);
const before = flat.clone();
const logged1 = flat.determinant();
const logged2 = flat.clone().invert().equals(before);
console.log(logged1, logged2);
assert.equal(before.determinant(), 0);
const inverted = flat.clone().invert();
assert.ok(inverted.equals(before));
assert.ok(flat.equals(before));
```
**Out[13]=**
```text
0 true
```

`decompose` reads a negative scale as positive, and the returned rotation is then not valid. Set `signedScale` to keep a reflection, which always goes to the X scale.

**In[14]:=**
```ts
const position = new Vector3();
const rotation = new Quaternion();
const scale = new Vector3();
const m = new Matrix4().makeScale(-2, 3, 4);
m.decompose(position, rotation, scale);
console.log(scale.toArray(), rotation.length().toFixed(4));
m.decompose(position, rotation, scale, true);
console.log(scale.toArray(), rotation.length().toFixed(4));
m.decompose(position, rotation, scale);
assert.deepEqual(scale.toArray(), [2, 3, 4]);
assert.equal(rotation.length().toFixed(4), "0.7071");
m.decompose(position, rotation, scale, true);
assert.deepEqual(scale.toArray(), [-2, 3, 4]);
assert.equal(rotation.length().toFixed(4), "1.0000");
```
**Out[14]=**
```text
[2,3,4] 0.7071
[-2,3,4] 1.0000
```

The bounds of `makeOrthographic` and `setOrthographic` are in a different order. The wrong order turns the image upside down.

**In[15]:=**
```ts
const right = new Matrix4().makeOrthographic(-1, 1, 1, -1, 0, 1);
const wrong = new Matrix4().setOrthographic(-1, 1, 1, -1, 0, 1);
console.log(right.elements[5], wrong.elements[5]);
assert.equal(right.elements[5], 1);
assert.equal(wrong.elements[5], -1);
```
**Out[15]=**
```text
1 -1
```

`makeRotationAxis` does not normalize the axis. A longer axis gives a matrix that is not a rotation.

**In[16]:=**
```ts
const unit = new Matrix4().makeRotationAxis(new Vector3(0, 1, 0), 1);
const long = new Matrix4().makeRotationAxis(new Vector3(0, 2, 0), 1);
console.log(unit.determinant().toFixed(4), long.determinant().toFixed(4));
assert.equal(unit.determinant().toFixed(4), "1.0000");
assert.equal(long.determinant().toFixed(4), "7.4328");
```
**Out[16]=**
```text
1.0000 7.4328
```

`clone` always gives a plain `Matrix4`, also for a subclass instance.

**In[17]:=**
```ts
class TaggedMatrix extends Matrix4 {}
const copy = new TaggedMatrix().clone();
console.log(copy instanceof Matrix4, copy instanceof TaggedMatrix);
assert.ok(copy instanceof Matrix4);
assert.ok(!(copy instanceof TaggedMatrix));
```
**Out[17]=**
```text
true false
```

## See Also

[`Vector3`](../vectors/Vector3.md) · [`Quaternion`](../rotations/Quaternion.md) · [`DepthRange`](DepthRange.md) · [`WebGLCoordinateSystem`](WebGLCoordinateSystem.md) · [`WebGPUCoordinateSystem`](WebGPUCoordinateSystem.md) · [`EulerOrder`](../rotations/EulerOrder.md)

## Reference

- [Public API index](../../../API.md)
- [Matrices category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/matrix4.ts#L77`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L77)

<!-- END GENERATED -->
