[fourJS Reference](../../index.md) / [Matrices](index.md) / writeNormalMatrixOrIdentity

# writeNormalMatrixOrIdentity

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/matrix3.ts:530`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix3.ts#L530)

**Usage**

```ts
writeNormalMatrixOrIdentity(model, target, offset = 0, columnStride = 3)
```

`writeNormalMatrixOrIdentity(model, target, offset?, columnStride?)` writes the normal matrix of `model` to the typed array `target`, or writes the identity when `model` is `null` or singular.

## Import

```ts
import { writeNormalMatrixOrIdentity } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { writeNormalMatrixOrIdentity } from 'fourJS/math';
import { writeNormalMatrixOrIdentity } from '@fourjs/math';
```

## Details

- The normal matrix is the inverse transpose of the upper-left 3x3 part of `model`. The translation has no effect.
- The three columns are written in column-major order, with three numbers for each column.
- `offset` and `columnStride` count elements, not bytes. A stride of 4 leaves one element of padding after each column, and the function does not write to the padding.
- `target` is a `Float32Array` or a `Float64Array` that the caller owns. The function returns nothing and does not change `model`.
- A model is singular when its computed determinant is exactly 0. A nearly singular model gives large elements.
- The matrix is not normalized. A uniform scale of 2 gives diagonal elements of 0.5, so normalize a transformed normal before you use it as a direction.

### TypeScript signatures

```ts
function writeNormalMatrixOrIdentity(model: Matrix4 | null, target: Elements, offset?: number, columnStride?: number): void
```

## Examples

Additional imports for these examples

```ts
import { writeNormalMatrixOrIdentity, Matrix3, Matrix4, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Write the normal matrix of a non-uniform scale.

**In[1]:=**
```ts
const out = new Float32Array(9);
writeNormalMatrixOrIdentity(new Matrix4().makeScale(2, 4, 1), out);
console.log(out);
assert.deepEqual(Array.from(out), [0.5, 0, 0, 0, 0.25, 0, 0, 0, 1]);
```
**Out[1]=**
```text
[0.5,0,0,0,0.25,0,0,0,1]
```

### Scope

Write at an offset with a column stride of 4. The padding keeps its value.

**In[2]:=**
```ts
const out = new Float32Array(14).fill(9);
writeNormalMatrixOrIdentity(new Matrix4().makeScale(2, 2, 2), out, 2, 4);
console.log(out);
assert.deepEqual(Array.from(out), [9, 9, 0.5, 0, 0, 9, 0, 0.5, 0, 9, 0, 0, 0.5, 9]);
```
**Out[2]=**
```text
[9,9,0.5,0,0,9,0,0.5,0,9,0,0,0.5,9]
```

Give `null` when there is no model matrix.

**In[3]:=**
```ts
const out = new Float64Array(9);
writeNormalMatrixOrIdentity(null, out);
console.log(out);
assert.deepEqual(Array.from(out), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
```
**Out[3]=**
```text
[1,0,0,0,1,0,0,0,1]
```

### Properties and Relations

For a model that is not singular, the elements are the same as those of `Matrix3.setNormalFromMatrix4`.

**In[4]:=**
```ts
const model = new Matrix4().makeRotationX(0.7).scale(new Vector3(1, 2, 3));
const out = new Float64Array(9);
writeNormalMatrixOrIdentity(model, out);
const same = new Matrix3().fromArray(out).equals(new Matrix3().setNormalFromMatrix4(model));
console.log(same);
assert.equal(same, true);
```
**Out[4]=**
```text
true
```

The normal matrix keeps a normal perpendicular to the surface. The model matrix does not.

**In[5]:=**
```ts
const model = new Matrix4().makeScale(2, 1, 1);
const out = new Float64Array(9);
writeNormalMatrixOrIdentity(model, out);
const tangent = new Vector3(1, 1, 0).transformDirection(model);
const good = new Vector3(1, -1, 0).applyMatrix3(new Matrix3().fromArray(out));
const bad = new Vector3(1, -1, 0).transformDirection(model);
const dots = [good.dot(tangent), bad.dot(tangent)];
console.log(dots);
assert.deepEqual(dots, [0, 3]);
```
**Out[5]=**
```text
[0,3]
```

### Possible Issues

A singular model gives the identity, and the function does not report it. Here the scale of 2 on X has no effect.

**In[6]:=**
```ts
const out = new Float32Array(9);
writeNormalMatrixOrIdentity(new Matrix4().makeScale(2, 1, 0), out);
console.log(out);
assert.deepEqual(Array.from(out), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
```
**Out[6]=**
```text
[1,0,0,0,1,0,0,0,1]
```

The length of `target` is not checked. A typed array ignores the writes past its end, so the matrix is incomplete.

**In[7]:=**
```ts
const out = new Float32Array(8);
writeNormalMatrixOrIdentity(null, out);
console.log(out);
assert.deepEqual(Array.from(out), [1, 0, 0, 0, 1, 0, 0, 0]);
```
**Out[7]=**
```text
[1,0,0,0,1,0,0,0]
```

## See Also

[`Matrix3`](Matrix3.md) · [`Matrix4`](Matrix4.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Matrices category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/matrix3.ts#L530`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix3.ts#L530)

<!-- END GENERATED -->
