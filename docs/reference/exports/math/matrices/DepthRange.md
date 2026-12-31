[fourJS Reference](../../index.md) / [Matrices](index.md) / DepthRange

# DepthRange

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/matrix4.ts:45`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L45)

**Usage**

```ts
"negative-one-to-one" | "zero-to-one" | "reversed-zero-to-one"
```

`DepthRange` is the string union that selects the clip-space depth to which a projection matrix maps the near and far planes.

## Import

```ts
import type { DepthRange } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { DepthRange } from 'fourJS/math';
import type { DepthRange } from '@fourjs/math';
```

## Details

- `"negative-one-to-one"` maps the near plane to -1 and the far plane to 1. This is the OpenGL and WebGL 2 convention, and it is the default of the `Matrix4` projection methods that take a `DepthRange` and of `Frustum.setFromViewProjection`.
- `"zero-to-one"` maps the near plane to 0 and the far plane to 1. This is the WebGPU, Direct3D and Vulkan convention.
- `"reversed-zero-to-one"` maps the near plane to 1 and the far plane to 0.
- `Matrix4.setPerspective`, `Matrix4.setPerspectiveFrustum` and `Matrix4.setOrthographic` take the value as their last argument.
- `Matrix4.makePerspective` and `Matrix4.makeOrthographic` do not take a `DepthRange`. They select one from a numeric coordinate system and a `reversedDepth` flag.
- A matrix does not record its depth range. Give the same value to each query that uses the projection, such as the extraction of frustum planes.
- The type exists only at compile time, and the methods do not validate the string at run time. For an unknown string, `setPerspective` and `setPerspectiveFrustum` use `"negative-one-to-one"`, but `setOrthographic` and `Frustum.setFromViewProjection` use `"zero-to-one"`.

### TypeScript signatures

```ts
type DepthRange =
  "negative-one-to-one" | "zero-to-one" | "reversed-zero-to-one";
```

## Examples

Additional imports for these examples

```ts
import { Matrix4, Vector3, WebGPUCoordinateSystem, Frustum } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Compare the depth of the near and far planes for each value.

**In[1]:=**
```ts
for (const range of ['negative-one-to-one', 'zero-to-one', 'reversed-zero-to-one']) {
  const m = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, range);
  const depth = (z) => new Vector3(0, 0, z).applyProjection(m).z;
  console.log(range, depth(-1), depth(-3));
}
const expected = { 'negative-one-to-one': [-1, 1], 'zero-to-one': [0, 1], 'reversed-zero-to-one': [1, 0] };
for (const [range, [nearDepth, farDepth]] of Object.entries(expected)) {
  const m = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, range);
  assert.equal(new Vector3(0, 0, -1).applyProjection(m).z, nearDepth);
  assert.equal(new Vector3(0, 0, -3).applyProjection(m).z, farDepth);
}
```
**Out[1]=**
```text
negative-one-to-one -1 1
zero-to-one 0 1
reversed-zero-to-one 1 0
```

### Scope

Orthographic projections use the same values. The depth is then linear in the distance.

**In[2]:=**
```ts
for (const range of ['negative-one-to-one', 'zero-to-one', 'reversed-zero-to-one']) {
  const m = new Matrix4().setOrthographic(-1, 1, -1, 1, 0, 4, range);
  const logged1 = range;
  const logged2 = [0, -2, -4].map((z) => new Vector3(0, 0, z).applyProjection(m).z);
  console.log(logged1, logged2);
}
const expected = { 'negative-one-to-one': [-1, 0, 1], 'zero-to-one': [0, 0.5, 1], 'reversed-zero-to-one': [1, 0.5, 0] };
for (const [range, depths] of Object.entries(expected)) {
  const m = new Matrix4().setOrthographic(-1, 1, -1, 1, 0, 4, range);
  [0, -2, -4].forEach((z, i) => assert.equal(new Vector3(0, 0, z).applyProjection(m).z, depths[i]));
}
```
**Out[2]=**
```text
negative-one-to-one [-1,0,1]
zero-to-one [0,0.5,1]
reversed-zero-to-one [1,0.5,0]
```

A reversed depth range with an infinite far distance. The depth goes toward 0 as the distance increases.

**In[3]:=**
```ts
const m = new Matrix4().setPerspective(Math.PI / 2, 1, 1, Infinity, 'reversed-zero-to-one');
const logged1 = [1, 2, 1000].map((d) => new Vector3(0, 0, -d).applyProjection(m).z);
console.log(logged1);
[1, 0.5, 0.001].forEach((depth, i) => assert.equal(new Vector3(0, 0, -[1, 2, 1000][i]).applyProjection(m).z, depth));
```
**Out[3]=**
```text
[1,0.5,0.001]
```

### Properties and Relations

`WebGPUCoordinateSystem` selects `"zero-to-one"` in the methods that take a number.

**In[4]:=**
```ts
const a = new Matrix4().makeOrthographic(-1, 1, 1, -1, 0, 4, WebGPUCoordinateSystem);
const b = new Matrix4().setOrthographic(-1, 1, -1, 1, 0, 4, 'zero-to-one');
console.log(a.equals(b));
assert.ok(a.equals(b));
```
**Out[4]=**
```text
true
```

### Possible Issues

An unknown string is not an error, and the fallback is not the same in all methods. A perspective projection gets the default depth range, but an orthographic projection gets `"zero-to-one"`.

**In[5]:=**
```ts
const perspective = new Matrix4().setPerspective(1, 1, 1, 10, 'zero-one');
const logged1 = perspective.equals(new Matrix4().setPerspective(1, 1, 1, 10));
console.log(logged1);
const orthographic = new Matrix4().setOrthographic(-1, 1, -1, 1, 1, 3, 'zero-one');
const logged2 = orthographic.equals(new Matrix4().setOrthographic(-1, 1, -1, 1, 1, 3, 'zero-to-one'));
console.log(logged2);
assert.ok(perspective.equals(new Matrix4().setPerspective(1, 1, 1, 10, 'negative-one-to-one')));
assert.ok(orthographic.equals(new Matrix4().setOrthographic(-1, 1, -1, 1, 1, 3, 'zero-to-one')));
```
**Out[5]=**
```text
true
true
```

A query with a different depth range than the projection gives a wrong answer. Here a point between the camera and the near plane is reported as visible.

**In[6]:=**
```ts
const projection = new Matrix4().setPerspectiveFrustum(-1, 1, -1, 1, 1, 3, 'zero-to-one');
const point = new Vector3(0, 0, -0.8);
for (const range of ['zero-to-one', 'negative-one-to-one']) {
  const logged1 = range;
  const logged2 = new Frustum().setFromViewProjection(projection, range).containsPoint(point);
  console.log(logged1, logged2);
}
assert.equal(new Frustum().setFromViewProjection(projection, 'zero-to-one').containsPoint(point), false);
assert.equal(new Frustum().setFromViewProjection(projection, 'negative-one-to-one').containsPoint(point), true);
```
**Out[6]=**
```text
zero-to-one false
negative-one-to-one true
```

## See Also

[`Matrix4`](Matrix4.md) · [`WebGLCoordinateSystem`](WebGLCoordinateSystem.md) · [`WebGPUCoordinateSystem`](WebGPUCoordinateSystem.md)

## Reference

- [Public API index](../../../API.md)
- [Matrices category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/matrix4.ts#L45`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/matrix4.ts#L45)

<!-- END GENERATED -->
