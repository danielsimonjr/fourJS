[fourJS Reference](../../index.md) / [Matrices](index.md) / WebGPUCoordinateSystem

# WebGPUCoordinateSystem

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** const · **Entry:** `./math` · **Source:** [`packages/math/src/matrix4.ts:21`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L21)

**Usage**

```ts
WebGPUCoordinateSystem
```

`WebGPUCoordinateSystem` is the numeric constant 2001 that selects the `"zero-to-one"` clip-space depth range in `Matrix4.makePerspective` and `Matrix4.makeOrthographic`.

## Import

```ts
import { WebGPUCoordinateSystem } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { WebGPUCoordinateSystem } from 'fourJS/math';
import { WebGPUCoordinateSystem } from '@fourjs/math';
```

## Details

- The value is 2001. The other coordinate-system constant, `WebGLCoordinateSystem`, is 2000.
- A projection that is built with this constant maps the near plane to a depth of 0 and the far plane to a depth of 1.
- It is not the default. `makePerspective` and `makeOrthographic` use `WebGLCoordinateSystem` when the `coordinateSystem` argument is omitted.
- The constant affects only the depth. The horizontal and vertical elements of the projection are the same for both coordinate systems.
- When the `reversedDepth` argument of these methods is true, the depth range is `"reversed-zero-to-one"`, and the coordinate-system argument is not used.
- `setPerspective`, `setPerspectiveFrustum` and `setOrthographic` take a `DepthRange` string, not this constant.
- A number other than 2000 or 2001 throws `RangeError: Unknown projection coordinate system: <value>`, unless `reversedDepth` is true.

### TypeScript signatures

```ts
const WebGPUCoordinateSystem: 2001
```

## Examples

Additional imports for these examples

```ts
import { WebGPUCoordinateSystem, WebGLCoordinateSystem, Matrix4, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

The value of the constant.

**In[1]:=**
```ts
console.log(WebGPUCoordinateSystem);
assert.equal(WebGPUCoordinateSystem, 2001);
```
**Out[1]=**
```text
2001
```

Build a perspective projection, and find the depth of the near and far planes.

**In[2]:=**
```ts
const m = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGPUCoordinateSystem);
const logged1 = new Vector3(0, 0, -1).applyProjection(m).z;
console.log(logged1);
const logged2 = new Vector3(0, 0, -3).applyProjection(m).z;
console.log(logged2);
assert.equal(new Vector3(0, 0, -1).applyProjection(m).z, 0);
assert.equal(new Vector3(0, 0, -3).applyProjection(m).z, 1);
```
**Out[2]=**
```text
0
1
```

### Scope

Build an orthographic projection with the same depth range.

**In[3]:=**
```ts
const m = new Matrix4().makeOrthographic(-1, 1, 1, -1, 0, 4, WebGPUCoordinateSystem);
const logged1 = [0, -2, -4].map((z) => new Vector3(0, 0, z).applyProjection(m).z);
console.log(logged1);
[0, -2, -4].forEach((z, i) => assert.equal(new Vector3(0, 0, z).applyProjection(m).z, [0,0.5,1][i]));
```
**Out[3]=**
```text
[0,0.5,1]
```

### Properties and Relations

The constant is the numeric form of the `"zero-to-one"` depth range.

**In[4]:=**
```ts
const a = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGPUCoordinateSystem);
const b = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, 'zero-to-one');
console.log(a.equals(b));
assert.ok(a.equals(b), 'zero-to-one');
```
**Out[4]=**
```text
true
```

Only the depth elements differ between the two coordinate systems.

**In[5]:=**
```ts
const a = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGPUCoordinateSystem).elements;
const b = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGLCoordinateSystem).elements;
console.log([...a.keys()].filter((i) => a[i] !== b[i]));
assert.deepEqual([...a.keys()].filter((i) => a[i] !== b[i]), [10, 14]);
```
**Out[5]=**
```text
[10,14]
```

### Possible Issues

The constant is not a `DepthRange`. The `set...` methods do not reject a number: `setPerspectiveFrustum` then builds the `"negative-one-to-one"` range, but `setOrthographic` builds `"zero-to-one"`. Pass the string instead.

**In[6]:=**
```ts
const byNumber = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, WebGPUCoordinateSystem);
const logged1 = byNumber.equals(new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, 'negative-one-to-one'));
console.log(logged1);
const orthographic = new Matrix4().setOrthographic(-1, 1, -1, 1, 1, 3, WebGPUCoordinateSystem);
const logged2 = orthographic.equals(new Matrix4().setOrthographic(-1, 1, -1, 1, 1, 3, 'zero-to-one'));
console.log(logged2);
assert.ok(byNumber.equals(new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, 'negative-one-to-one')));
assert.ok(orthographic.equals(new Matrix4().setOrthographic(-1, 1, -1, 1, 1, 3, 'zero-to-one')));
```
**Out[6]=**
```text
true
true
```

With `reversedDepth` the constant has no effect. An unknown number is then not reported.

**In[7]:=**
```ts
const m = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGPUCoordinateSystem, true);
const logged1 = new Vector3(0, 0, -1).applyProjection(m).z;
const logged2 = new Vector3(0, 0, -3).applyProjection(m).z;
console.log(logged1, logged2);
const logged3 = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, 99, true).equals(m);
console.log(logged3);
try {
  new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, 99);
} catch (e) {
  console.log(e.name + ': ' + e.message);
}
assert.equal(new Vector3(0, 0, -1).applyProjection(m).z, 1);
assert.equal(new Vector3(0, 0, -3).applyProjection(m).z, 0);
assert.ok(new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, 99, true).equals(m));
assert.throws(() => new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, 99), { name: 'RangeError', message: 'Unknown projection coordinate system: 99' });
```
**Out[7]=**
```text
1 0
true
RangeError: Unknown projection coordinate system: 99
```

## See Also

[`WebGLCoordinateSystem`](WebGLCoordinateSystem.md) · [`DepthRange`](DepthRange.md) · [`Matrix4`](Matrix4.md)

## Reference

- [Public API index](../../../API.md)
- [Matrices category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/matrix4.ts#L21`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L21)

<!-- END GENERATED -->
