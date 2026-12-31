[fourJS Reference](../../index.md) / [Matrices](index.md) / Matrix3

# Matrix3

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/matrix3.ts:37`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix3.ts#L37)

**Usage**

```ts
new Matrix3(n11?, n12?, ..., n33?)
```

`Matrix3` is a mutable 3x3 matrix, stored in column-major order in a `Float64Array` of 9 elements, that represents linear 3D maps, normal matrices and homogeneous 2D transforms.

## Import

```ts
import { Matrix3 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Matrix3 } from 'fourJS/math';
import { Matrix3 } from '@fourjs/math';
```

## Details

- The constructor without arguments gives the identity. With nine arguments it reads them in row-major order, as `set` does. Any other number of arguments is ignored and gives the identity.
- `elements[column * 3 + row]` is the storage order. The translation of a homogeneous 2D transform is in `elements[6]` and `elements[7]`. The array object is never replaced; only its contents change.
- `set` and the constructor take row-major arguments. `fromArray`, `toArray` and `elements` use column-major order.
- `a.multiply(b)` sets `a` to `a * b`, so the combined transform applies `b` first. `a.premultiply(b)` sets `a` to `b * a`. An operand can be the receiver.
- `makeTranslation`, `makeRotation` and `makeScale` replace the matrix with a 2D transform. `translate`, `rotate` and `scale` add a transform that applies after the current one.
- Angles are in radians. For a positive angle and +Y up, `makeRotation` is counter-clockwise, but `rotate` and `setUvTransform` are clockwise.
- `setUvTransform(tx, ty, sx, sy, angle, cx, cy)` rotates about the center `(cx, cy)`, then scales about the same center, and then translates by `(tx, ty)`.
- `invert()` inverts a matrix whose computed determinant is not 0. If the computed determinant is exactly 0, the matrix does not change and the hook does not run.
- `setNormalFromMatrix4(m)` and `getNormalMatrix(m)` write the inverse transpose of the upper-left 3x3 part of `m`, which keeps normals perpendicular to surfaces after a non-uniform scale. For a determinant of exactly 0, `setNormalFromMatrix4` leaves the matrix unchanged and `getNormalMatrix` writes zeros.
- `equals` compares exactly. `equalsApprox(m, epsilon = 1e-6)` uses an absolute tolerance for each element.
- Mutating methods call the optional `onChanged` hook once, after the last write. A direct write to `elements` does not call it, and `copy` and `clone` do not copy it.

### TypeScript signatures

```ts
class Matrix3
new Matrix3(...rows: [] | Parameters<Matrix3["set"]>): Matrix3
```

## Public Members

<a id="member-elements"></a>
- `readonly elements: Float64Array<ArrayBufferLike>` — The nine elements in column-major order. The array object is never replaced.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional hook that mutating methods call after the last write. `copy` and `clone` do not copy it.
<a id="member-ismatrix3"></a>
- `isMatrix3: true` — Always `true`. Identifies a 3x3 matrix.
<a id="member-setfrommatrix4"></a>
- `setFromMatrix4(m: Matrix4): Matrix3` — Same operation as `setFromMatrix4Upper3x3`.
<a id="member-maketranslation"></a>
- `makeTranslation(offset: Vector2): Matrix3` — Sets the matrix to a 2D translation. Takes a `Vector2` or two numbers.
<a id="member-makerotation"></a>
- `makeRotation(angle: number): Matrix3` — Sets the matrix to a 2D rotation by an angle in radians, counter-clockwise when the angle is positive.
<a id="member-makescale"></a>
- `makeScale(x: number, y: number): Matrix3` — Sets the matrix to a 2D scale.
<a id="member-setuvtransform"></a>
- `setUvTransform(tx: number, ty: number, sx: number, sy: number, angle: number, cx: number, cy: number): Matrix3` — Sets the matrix to a texture-coordinate transform: a clockwise rotation and a scale about `(cx, cy)`, then a translation by `(tx, ty)`.
<a id="member-toarray"></a>
- `toArray(): number[]` — Writes the elements in column-major order to `target` at `offset`, or to a new array, and returns that array.
<a id="member-extractbasis"></a>
- `extractBasis(xAxis: Vector3, yAxis: Vector3, zAxis: Vector3): Matrix3` — Writes the three columns to three vectors. The matrix does not change.
<a id="member-transposeintoarray"></a>
- `transposeIntoArray(target: { [index: number]: number; }): Matrix3` — Writes the transpose, in column-major order, to an array. The matrix does not change.
<a id="member-scale"></a>
- `scale(x: number, y: number): Matrix3` — Adds a 2D scale that applies after the current transform.
<a id="member-rotate"></a>
- `rotate(angle: number): Matrix3` — Adds a 2D rotation that applies after the current transform. A positive angle in radians is clockwise.
<a id="member-translate"></a>
- `translate(x: number, y: number): Matrix3` — Adds a 2D translation that applies after the current transform.
<a id="member-set"></a>
- `set(n11: number, n12: number, n13: number, n21: number, n22: number, n23: number, n31: number, n32: number, n33: number): Matrix3` — Sets the nine elements from row-major arguments.
<a id="member-multiplyscalar"></a>
- `multiplyScalar(scalar: number): Matrix3` — Multiplies every element by a number.
<a id="member-equals"></a>
- `equals(m: Matrix3): boolean` — Returns true when all elements are exactly equal.
<a id="member-identity"></a>
- `identity(): Matrix3` — Sets the matrix to the identity.
<a id="member-copy"></a>
- `copy(m: Matrix3): Matrix3` — Copies the elements of `m`. The hook of `m` is not copied.
<a id="member-fromarray"></a>
- `fromArray(values: ArrayLike<number>, offset?: number): Matrix3` — Reads nine consecutive numbers in column-major order, starting at `offset`.
<a id="member-clone"></a>
- `clone(): Matrix3` — Returns a new matrix with the same elements and no hook, made with the constructor of the receiver.
<a id="member-multiply"></a>
- `multiply(m: Matrix3): Matrix3` — Sets the matrix to `this * m`, so the result applies `m` first.
<a id="member-premultiply"></a>
- `premultiply(m: Matrix3): Matrix3` — Sets the matrix to `m * this`, so the result applies `m` last.
<a id="member-multiplymatrices"></a>
- `multiplyMatrices(left: Matrix3, right: Matrix3): Matrix3` — Sets the matrix to `left * right`. Either operand can be the receiver.
<a id="member-determinant"></a>
- `determinant(): number` — Returns the determinant.
<a id="member-invert"></a>
- `invert(): Matrix3` — Inverts the matrix. When the computed determinant is exactly 0, the matrix does not change and the hook does not run.
<a id="member-transpose"></a>
- `transpose(): Matrix3` — Exchanges rows and columns.
<a id="member-setfrommatrix4upper3x3"></a>
- `setFromMatrix4Upper3x3(m: Matrix4): Matrix3` — Copies the upper-left 3x3 part of a 4x4 matrix. The translation is ignored.
<a id="member-setnormalfrommatrix4"></a>
- `setNormalFromMatrix4(m: Matrix4): Matrix3` — Writes the inverse transpose of the upper-left 3x3 part of `m`. When its determinant is exactly 0, the matrix does not change and the hook does not run.
<a id="member-getnormalmatrix"></a>
- `getNormalMatrix(m: Matrix4): Matrix3` — Writes the inverse transpose of the upper-left 3x3 part of `m`, or zeros when its determinant is exactly 0.
<a id="member-equalsapprox"></a>
- `equalsApprox(m: Matrix3, epsilon?: number): boolean` — Returns true when each element differs by at most `epsilon`, which defaults to 1e-6.

## Examples

Additional imports for these examples

```ts
import { Matrix3, Matrix4, Vector2, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

The arguments are in row-major order, but the storage is in column-major order.

**In[1]:=**
```ts
const m = new Matrix3(1, 2, 3, 4, 5, 6, 7, 8, 10);
const determinant = m.determinant();
console.log(m.elements, determinant);
assert.deepEqual(Array.from(m.elements), [1, 4, 7, 2, 5, 8, 3, 6, 10]);
assert.equal(determinant, -3);
```
**Out[1]=**
```text
[1,4,7,2,5,8,3,6,10] -3
```

Build a 2D transform and apply it to a point.

**In[2]:=**
```ts
const m = new Matrix3().makeScale(2, 3).translate(10, 20);
const p = new Vector2(1, 1).applyMatrix3(m).toArray();
console.log(p);
assert.deepEqual(p, [12, 23]);
```
**Out[2]=**
```text
[12,23]
```

### Scope

Build the normal matrix of a transform with a non-uniform scale. The translation has no effect.

**In[3]:=**
```ts
const model = new Matrix4().makeScale(2, 4, 1).setPosition(5, 6, 7);
const normal = new Matrix3().setNormalFromMatrix4(model);
console.log(normal.elements);
assert.deepEqual(Array.from(normal.elements), [0.5, 0, 0, 0, 0.25, 0, 0, 0, 1]);
```
**Out[3]=**
```text
[0.5,0,0,0,0.25,0,0,0,1]
```

Transform texture coordinates. The center does not move when the translation is zero.

**In[4]:=**
```ts
const m = new Matrix3().setUvTransform(0, 0, 2, 2, Math.PI / 2, 0.5, 0.5);
const center = new Vector2(0.5, 0.5).applyMatrix3(m);
const corner = new Vector2(1, 0.5).applyMatrix3(m);
console.log(center.x.toFixed(3), center.y.toFixed(3), corner.x.toFixed(3), corner.y.toFixed(3));
assert.ok(Math.abs(center.x - 0.5) < 1e-12 && Math.abs(center.y - 0.5) < 1e-12);
assert.ok(Math.abs(corner.x - 0.5) < 1e-12 && Math.abs(corner.y + 0.5) < 1e-12);
```
**Out[4]=**
```text
0.500 0.500 0.500 -0.500
```

Read the columns of the rotation part of a 4x4 matrix.

**In[5]:=**
```ts
const m = new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(Math.PI / 2));
const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
m.extractBasis(x, y, z);
const rows = [x, y, z].map((v) => v.toArray().map((c) => c.toFixed(1)).join(' '));
console.log(rows.join(' | '));
assert.ok(x.equalsApprox(new Vector3(0, 1, 0)));
assert.ok(y.equalsApprox(new Vector3(-1, 0, 0)));
assert.equal(z.toArray().join(' ') === '0 0 1', true);
```
**Out[5]=**
```text
0.0 1.0 0.0 | -1.0 0.0 0.0 | 0.0 0.0 1.0
```

### Properties and Relations

In a product, the right operand applies first.

**In[6]:=**
```ts
const move = new Matrix3().makeTranslation(10, 0);
const grow = new Matrix3().makeScale(2, 2);
const growFirst = new Vector2(1, 0).applyMatrix3(move.clone().multiply(grow)).x;
const moveFirst = new Vector2(1, 0).applyMatrix3(move.clone().premultiply(grow)).x;
console.log(growFirst, moveFirst);
assert.equal(growFirst, 12);
assert.equal(moveFirst, 22);
```
**Out[6]=**
```text
12 22
```

The product of a matrix and its inverse is the identity.

**In[7]:=**
```ts
const m = new Matrix3(2, 1, 0, 0, 3, 1, 1, 0, 1);
const product = m.clone().invert().multiply(m);
const isIdentity = product.equalsApprox(new Matrix3(), 1e-12);
console.log(isIdentity);
assert.equal(isIdentity, true);
```
**Out[7]=**
```text
true
```

`makeRotation` and `rotate` turn in opposite directions for the same angle.

**In[8]:=**
```ts
const quarter = Math.PI / 2;
const made = new Vector2(1, 0).applyMatrix3(new Matrix3().makeRotation(quarter));
const added = new Vector2(1, 0).applyMatrix3(new Matrix3().rotate(quarter));
console.log(made.y, added.y);
assert.equal(made.y, 1);
assert.equal(added.y, -1);
```
**Out[8]=**
```text
1 -1
```

### Possible Issues

A singular matrix does not change, and `invert` does not report an error. Check the determinant first.

**In[9]:=**
```ts
const m = new Matrix3().makeScale(2, 0);
let calls = 0;
m.onChanged = () => {
  calls += 1;
};
const before = m.toArray();
m.invert();
const after = m.toArray();
console.log(after, calls);
assert.deepEqual(after, before);
assert.equal(calls, 0);
```
**Out[9]=**
```text
[2,0,0,0,0,0,0,0,1] 0
```

The two normal-matrix methods treat a singular matrix differently. `setNormalFromMatrix4` keeps the old elements, and `getNormalMatrix` writes zeros.

**In[10]:=**
```ts
const flat = new Matrix4().makeScale(1, 1, 0);
const kept = new Matrix3().setNormalFromMatrix4(flat).elements[0];
const cleared = new Matrix3().getNormalMatrix(flat).elements[0];
console.log(kept, cleared);
assert.equal(kept, 1);
assert.equal(cleared, 0);
```
**Out[10]=**
```text
1 0
```

`fromArray` takes column-major order, but `set` takes row-major order.

**In[11]:=**
```ts
const n = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const same = new Matrix3().fromArray(n).equals(new Matrix3().set(...n));
const transposed = new Matrix3().fromArray(n).transpose().equals(new Matrix3().set(...n));
console.log(same, transposed);
assert.equal(same, false);
assert.equal(transposed, true);
```
**Out[11]=**
```text
false true
```

A constructor call that does not have nine arguments gives the identity without an error.

**In[12]:=**
```ts
const elements = new Matrix3(2, 0, 0, 2).toArray();
console.log(elements);
assert.deepEqual(elements, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
```
**Out[12]=**
```text
[1,0,0,0,1,0,0,0,1]
```

## See Also

[`Matrix4`](Matrix4.md) · [`Matrix2`](Matrix2.md) · [`Vector2`](../vectors/Vector2.md) · [`Vector3`](../vectors/Vector3.md) · [`writeNormalMatrixOrIdentity`](writeNormalMatrixOrIdentity.md)

## Reference

- [Public API index](../../../API.md)
- [Matrices category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/matrix3.ts#L37`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix3.ts#L37)

<!-- END GENERATED -->
