[fourJS Reference](../../index.md) / [Matrices](index.md) / WebGLCoordinateSystem

# WebGLCoordinateSystem

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** const · **Entry:** `./math` · **Source:** [`packages/math/src/matrix4.ts:19`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L19)

**Usage**

```ts
WebGLCoordinateSystem
```

`WebGLCoordinateSystem` is the numeric constant 2000 that selects the `"negative-one-to-one"` clip-space depth range in `Matrix4.makePerspective` and `Matrix4.makeOrthographic`.

## Import

```ts
import { WebGLCoordinateSystem } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { WebGLCoordinateSystem } from 'fourJS/math';
import { WebGLCoordinateSystem } from '@fourjs/math';
```

## Details

- The value is 2000. The other coordinate-system constant, `WebGPUCoordinateSystem`, is 2001.
- A projection that is built with this constant maps the near plane to a depth of -1 and the far plane to a depth of 1.
- It is the default of the `coordinateSystem` parameter of `makePerspective` and `makeOrthographic`.
- The constant affects only the depth. The horizontal and vertical elements of the projection are the same for both coordinate systems.
- When the `reversedDepth` argument of these methods is true, the depth range is `"reversed-zero-to-one"`, and the coordinate-system argument is not used.
- `setPerspective`, `setPerspectiveFrustum` and `setOrthographic` take a `DepthRange` string, not this constant.
- A number other than 2000 or 2001 throws `RangeError: Unknown projection coordinate system: <value>`, unless `reversedDepth` is true.

### TypeScript signatures

```ts
const WebGLCoordinateSystem: 2000
```

## Examples

Additional imports for these examples

```ts
import { WebGLCoordinateSystem, WebGPUCoordinateSystem, Matrix4, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

The value of the constant.

**In[1]:=**
```ts
console.log(WebGLCoordinateSystem);
assert.equal(WebGLCoordinateSystem, 2000);
```
**Out[1]=**
```text
2000
```

Build a perspective projection, and find the depth of the near and far planes.

**In[2]:=**
```ts
const m = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGLCoordinateSystem);
const logged1 = new Vector3(0, 0, -1).applyProjection(m).z;
console.log(logged1);
const logged2 = new Vector3(0, 0, -3).applyProjection(m).z;
console.log(logged2);
assert.equal(new Vector3(0, 0, -1).applyProjection(m).z, -1);
assert.equal(new Vector3(0, 0, -3).applyProjection(m).z, 1);
```
**Out[2]=**
```text
-1
1
```

### Scope

Build an orthographic projection with the same depth range.

**In[3]:=**
```ts
const m = new Matrix4().makeOrthographic(-1, 1, 1, -1, 0, 4, WebGLCoordinateSystem);
const logged1 = [0, -2, -4].map((z) => new Vector3(0, 0, z).applyProjection(m).z);
console.log(logged1);
[0, -2, -4].forEach((z, i) => assert.equal(new Vector3(0, 0, z).applyProjection(m).z, [-1,0,1][i]));
```
**Out[3]=**
```text
[-1,0,1]
```

### Properties and Relations

The constant is the numeric form of the `"negative-one-to-one"` depth range.

**In[4]:=**
```ts
const a = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGLCoordinateSystem);
const b = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, 'negative-one-to-one');
console.log(a.equals(b));
assert.ok(a.equals(b), 'negative-one-to-one');
```
**Out[4]=**
```text
true
```

Only the depth elements differ between the two coordinate systems.

**In[5]:=**
```ts
const a = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGLCoordinateSystem).elements;
const b = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGPUCoordinateSystem).elements;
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
const byNumber = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, WebGLCoordinateSystem);
const logged1 = byNumber.equals(new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, 'negative-one-to-one'));
console.log(logged1);
const orthographic = new Matrix4().setOrthographic(-1, 1, -1, 1, 1, 3, WebGLCoordinateSystem);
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
const m = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 3, WebGLCoordinateSystem, true);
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

[`WebGPUCoordinateSystem`](WebGPUCoordinateSystem.md) · [`DepthRange`](DepthRange.md) · [`Matrix4`](Matrix4.md)

## Reference

- [Public API index](../../../API.md)
- [Matrices category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/matrix4.ts#L19`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L19)

<!-- END GENERATED -->
