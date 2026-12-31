[fourJS Reference](../../index.md) / [Matrices](index.md) / Matrix2

# Matrix2

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/matrix2.ts:4`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix2.ts#L4)

**Usage**

```ts
new Matrix2(n11?, n12?, n21?, n22?)
```

`Matrix2` is a mutable 2x2 matrix, stored in column-major order in a `Float64Array` of 4 elements.

## Import

```ts
import { Matrix2 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Matrix2 } from 'fourJS/math';
import { Matrix2 } from '@fourjs/math';
```

## Details

- The constructor without arguments gives the identity. With four arguments it reads them in row-major order, as `set` does.
- `elements[column * 2 + row]` is the storage order, so `elements` holds `n11`, `n21`, `n12`, `n22`. The array object is never replaced; only its contents change.
- `fromArray(values, offset = 0)` reads four numbers in column-major order. The source can be the `elements` array of the same matrix.
- The class only stores the elements. It has no method for multiplication, inversion, copying or cloning.
- `set`, `identity` and `fromArray` return the receiver and call the optional `onChanged` hook once, after the last write. A direct write to `elements` does not call it.

### TypeScript signatures

```ts
class Matrix2
new Matrix2(...rows: [] | [number, number, number, number]): Matrix2
```

## Public Members

<a id="member-elements"></a>
- `readonly elements: Float64Array<ArrayBuffer>` — The four elements in column-major order: `n11`, `n21`, `n12`, `n22`. The array object is never replaced.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional hook that `set`, `identity` and `fromArray` call after the last write.
<a id="member-ismatrix2"></a>
- `isMatrix2: true` — Always `true`. Identifies a 2x2 matrix.
<a id="member-set"></a>
- `set(n11: number, n12: number, n21: number, n22: number): Matrix2` — Sets the four elements from row-major arguments.
<a id="member-identity"></a>
- `identity(): Matrix2` — Sets the matrix to the identity.
<a id="member-fromarray"></a>
- `fromArray(values: ArrayLike<number>, offset?: number): Matrix2` — Reads four consecutive numbers in column-major order, starting at `offset`.

## Examples

Additional imports for these examples

```ts
import { Matrix2 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

The arguments are in row-major order, but the storage is in column-major order.

**In[1]:=**
```ts
const m = new Matrix2(1, 2, 3, 4);
console.log(m.elements);
assert.deepEqual(Array.from(m.elements), [1, 3, 2, 4]);
```
**Out[1]=**
```text
[1,3,2,4]
```

Without arguments the matrix is the identity.

**In[2]:=**
```ts
const m = new Matrix2();
console.log(m.elements);
assert.deepEqual(Array.from(m.elements), [1, 0, 0, 1]);
```
**Out[2]=**
```text
[1,0,0,1]
```

### Scope

Read a column-major matrix from packed storage at an offset.

**In[3]:=**
```ts
const packed = new Float32Array([9, 1, 3, 2, 4]);
const m = new Matrix2().fromArray(packed, 1);
console.log(m.elements);
assert.deepEqual(Array.from(m.elements), [1, 3, 2, 4]);
```
**Out[3]=**
```text
[1,3,2,4]
```

Use the `elements` array to multiply a column vector by the matrix.

**In[4]:=**
```ts
const e = new Matrix2(1, 2, 3, 4).elements;
const [x, y] = [5, 6];
const product = [e[0] * x + e[2] * y, e[1] * x + e[3] * y];
console.log(product);
assert.deepEqual(product, [17, 39]);
```
**Out[4]=**
```text
[17,39]
```

### Properties and Relations

`fromArray` with the `elements` of another matrix makes an independent copy.

**In[5]:=**
```ts
const a = new Matrix2(1, 2, 3, 4);
const b = new Matrix2().fromArray(a.elements);
a.identity();
console.log(b.elements);
assert.deepEqual(Array.from(b.elements), [1, 3, 2, 4]);
```
**Out[5]=**
```text
[1,3,2,4]
```

The storage array keeps its identity, and the hook runs once for each method call.

**In[6]:=**
```ts
const m = new Matrix2();
const storage = m.elements;
let calls = 0;
m.onChanged = () => {
  calls += 1;
};
m.set(1, 2, 3, 4);
m.identity();
m.elements[0] = 7;
const sameStorage = m.elements === storage;
console.log(calls, sameStorage);
assert.equal(calls, 2);
assert.equal(sameStorage, true);
```
**Out[6]=**
```text
2 true
```

### Possible Issues

`fromArray` takes column-major order, but `set` takes row-major order. The same four numbers give transposed matrices.

**In[7]:=**
```ts
const rows = new Matrix2().set(1, 2, 3, 4).elements;
const columns = new Matrix2().fromArray([1, 2, 3, 4]).elements;
console.log(rows, columns);
assert.deepEqual(Array.from(rows), [1, 3, 2, 4]);
assert.deepEqual(Array.from(columns), [1, 2, 3, 4]);
```
**Out[7]=**
```text
[1,3,2,4] [1,2,3,4]
```

The number of arguments is not checked at run time. An incomplete call leaves `NaN` in the matrix.

**In[8]:=**
```ts
const elements = Array.from(new Matrix2(1, 2).elements, String).join(' ');
console.log(elements);
assert.equal(elements, '1 NaN 2 NaN');
```
**Out[8]=**
```text
1 NaN 2 NaN
```

## See Also

[`Matrix3`](Matrix3.md) · [`Matrix4`](Matrix4.md) · [`Vector2`](../vectors/Vector2.md)

## Reference

- [Public API index](../../../API.md)
- [Matrices category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/matrix2.ts#L4`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix2.ts#L4)

<!-- END GENERATED -->
