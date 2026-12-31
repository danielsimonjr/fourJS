[fourJS Reference](../../index.md) / [Rotations](index.md) / QuaternionArray

# QuaternionArray

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/quaternion.ts:9`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/quaternion.ts#L9)

**Usage**

```ts
{ [index: number]: number }
```

`QuaternionArray` is the type of numeric storage that can be written by index, such as an ordinary array or a typed array, into which `Quaternion` methods write packed components.

## Import

```ts
import type { QuaternionArray } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { QuaternionArray } from 'fourJS/math';
import type { QuaternionArray } from '@fourjs/math';
```

## Details

- A quaternion occupies four consecutive elements in the order x, y, z, w.
- `Quaternion.toArray(target, offset)`, `Quaternion.multiplyQuaternionsFlat` and `Quaternion.slerpFlat` accept a `QuaternionArray` as their target. `toArray` and `multiplyQuaternionsFlat` return the target with its own type; `slerpFlat` returns nothing.
- Offsets count elements, not quaternions. The quaternion with index `i` starts at offset `4 * i`.
- The type does not require a `length`, and the methods do not check bounds.
- The type exists only at compile time. Inputs that are only read, such as the source of `fromArray`, use `ArrayLike<number>` instead.
- The four numbers are (x, y, z, w), not (w, x, y, z). They describe a rotation in a right-handed world with +Y up, and the angle that builds a rotation is in radians.

### TypeScript signatures

```ts
type QuaternionArray = { [index: number]: number };
```

## Examples

Additional imports for these examples

```ts
import { Quaternion, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Write two quaternions into one typed array.

**In[1]:=**
```ts
const packed = new Float32Array(8);
new Quaternion().toArray(packed, 0);
new Quaternion(0, 1, 0, 0).toArray(packed, 4);
console.log(packed);
assert.deepEqual(Array.from(packed), [0, 0, 0, 1, 0, 1, 0, 0]);
```
**Out[1]=**
```text
[0,0,0,1,0,1,0,0]
```

Without a target, `toArray` makes an ordinary array.

**In[2]:=**
```ts
console.log(new Quaternion(1, 2, 3, 4).toArray());
assert.deepEqual(new Quaternion(1, 2, 3, 4).toArray(), [1, 2, 3, 4]);
```
**Out[2]=**
```text
[1,2,3,4]
```

### Scope

Multiply two packed quaternions. The output range can be one of the inputs.

**In[3]:=**
```ts
const packed = [0, 1, 0, 0, 0, 0, 1, 0];
Quaternion.multiplyQuaternionsFlat(packed, 0, packed, 0, packed, 4);
console.log(packed);
assert.deepEqual(packed, [1, 0, 0, 0, 0, 0, 1, 0]);
```
**Out[3]=**
```text
[1,0,0,0,0,0,1,0]
```

Interpolate between two packed keyframes.

**In[4]:=**
```ts
const end = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1);
const keys = [...new Quaternion(), ...end];
const out = new Float64Array(4);
Quaternion.slerpFlat(out, 0, keys, 0, keys, 4, 0.25);
const logged1 = new Quaternion().fromArray(out).angleTo(new Quaternion()).toFixed(4);
console.log(logged1);
assert.equal(new Quaternion().fromArray(out).angleTo(new Quaternion()).toFixed(4), "0.2500");
```
**Out[4]=**
```text
0.2500
```

### Properties and Relations

`multiplyQuaternionsFlat` gives the same components as `Quaternion.multiply`.

**In[5]:=**
```ts
const a = new Quaternion(0.5, 0.5, 0.5, 0.5);
const b = new Quaternion(0, 0.6, 0, 0.8);
const flat = Quaternion.multiplyQuaternionsFlat([], 0, [...a], 0, [...b], 0);
const logged1 = flat.join() === a.clone().multiply(b).toArray().join();
console.log(logged1);
assert.deepEqual(flat, a.clone().multiply(b).toArray());
```
**Out[5]=**
```text
true
```

`fromArray` reads what `toArray` wrote.

**In[6]:=**
```ts
const q = new Quaternion(0.1, 0.2, 0.3, 0.4);
const logged1 = new Quaternion().fromArray(q.toArray(new Float64Array(6), 2), 2).equals(q);
console.log(logged1);
assert.ok(new Quaternion().fromArray(q.toArray(new Float64Array(6), 2), 2).equals(q));
```
**Out[6]=**
```text
true
```

### Possible Issues

A typed array has a fixed length. Components past its end are lost without an error.

**In[7]:=**
```ts
const small = new Float32Array(4);
new Quaternion(1, 2, 3, 4).toArray(small, 2);
console.log(small);
assert.deepEqual(Array.from(small), [0, 0, 1, 2]);
```
**Out[7]=**
```text
[0,0,1,2]
```

A `Float32Array` rounds the components, so an exact comparison fails after a round trip.

**In[8]:=**
```ts
const q = new Quaternion(0.1, 0.2, 0.3, 0.4);
const back = new Quaternion().fromArray(q.toArray(new Float32Array(4)));
console.log(back.equals(q), back.equalsApprox(q));
assert.equal(back.equals(q), false);
assert.equal(back.equalsApprox(q), true);
```
**Out[8]=**
```text
false true
```

## See Also

[`Quaternion`](Quaternion.md) · [`EulerOrder`](EulerOrder.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Rotations category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/quaternion.ts#L9`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/quaternion.ts#L9)

<!-- END GENERATED -->
