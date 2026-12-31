[fourJS Reference](../../index.md) / [Geometry](index.md) / Frustum

# Frustum

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/frustum.ts:72`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/frustum.ts#L72)

**Usage**

```ts
new Frustum()
```

`Frustum` holds the six clip planes of a view-projection matrix and tests points, spheres and axis-aligned boxes against them.

## Import

```ts
import { Frustum } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Frustum } from 'fourJS/math';
import { Frustum } from '@fourjs/math';
```

## Details

- `planes` holds six groups of four numbers `(nx, ny, nz, d)` in the order left, right, bottom, top, near, far.
- Each normal points into the frustum and usually has unit length. `n · p + d` is then the signed distance from the plane, and it is positive inside.
- `setFromViewProjection(m, depthRange = "negative-one-to-one")` takes the matrix `projection * view`. `depthRange` must be the value with which the projection was built.
- `set` takes six `Plane` objects in the same order, with normals that point inward. It normalizes them.
- A point on a plane is inside.
- The sphere and box tests are conservative. `false` is a proof that the volume is outside one plane. `true` can also occur for a volume near a corner that is outside the frustum.
- A `NaN` in the center or the radius of a sphere gives `true`. For a box, a plane whose test uses a `NaN` coordinate accepts the box, but another plane can still reject it. A plane whose normal has no length becomes `(0, 0, 0, Infinity)`, which accepts everything.
- A new `Frustum` has only zeros in `planes`, and it accepts every point.
- The class stores no matrix. Call `setFromViewProjection` again after the camera changes.

### TypeScript signatures

```ts
class Frustum
new Frustum(): Frustum
```

## Public Members

<a id="member-planes"></a>
- `readonly planes: Float64Array<ArrayBufferLike>` — The six planes as 24 numbers, `(nx, ny, nz, d)` for each plane, in the order left, right, bottom, top, near, far. The array object is never replaced.
<a id="member-set"></a>
- `set(planes_0: Plane, planes_1: Plane, planes_2: Plane, planes_3: Plane, planes_4: Plane, planes_5: Plane): Frustum` — Sets the planes from six `Plane` objects in the order left, right, bottom, top, near, far, and normalizes them.
<a id="member-copy"></a>
- `copy(source: Frustum): Frustum` — Copies the six planes of another frustum.
<a id="member-clone"></a>
- `clone(): Frustum` — Returns an independent frustum with the same planes.
<a id="member-setfromviewprojection"></a>
- `setFromViewProjection(viewProjection: Matrix4, depthRange?: DepthRange): Frustum` — Calculates the six planes from the matrix `projection * view`.
<a id="member-intersectssphere"></a>
- `intersectsSphere(center: Vector3, radius: number): boolean` — Returns false when the sphere is fully outside one plane, and true in all other cases.
<a id="member-containspoint"></a>
- `containsPoint(p: Vector3): boolean` — Returns true when the point is inside or on all six planes.
<a id="member-intersectsbox"></a>
- `intersectsBox(min: Vector3, max: Vector3): boolean` — Returns false when the box from `min` to `max` is fully outside one plane, and true in all other cases.

## Examples

Additional imports for these examples

```ts
import { Frustum, Matrix4, Vector3, Plane, Box3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Test points against a camera at the origin that looks along -Z, with near = 1 and far = 10.

**In[1]:=**
```ts
const projection = new Matrix4().setPerspective(Math.PI / 2, 1, 1, 10);
const frustum = new Frustum().setFromViewProjection(projection);
const results = [-5, -0.5, 5].map((z) => frustum.containsPoint(new Vector3(0, 0, z)));
console.log(results);
assert.deepEqual(results, [true, false, false]);
```
**Out[1]=**
```text
[true,false,false]
```

Test spheres. A sphere that is only partly inside is accepted.

**In[2]:=**
```ts
const projection = new Matrix4().setPerspective(Math.PI / 2, 1, 1, 10);
const frustum = new Frustum().setFromViewProjection(projection);
const partly = frustum.intersectsSphere(new Vector3(0, 0, -11), 2);
const outside = frustum.intersectsSphere(new Vector3(0, 0, -13), 2);
console.log(partly, outside);
assert.equal(partly, true);
assert.equal(outside, false);
```
**Out[2]=**
```text
true false
```

### Scope

Include the position of the camera. The view matrix is the inverse of the world matrix of the camera.

**In[3]:=**
```ts
const projection = new Matrix4().setPerspective(Math.PI / 2, 1, 1, 10);
const view = new Matrix4().makeTranslation(0, 0, 20).invert();
const frustum = new Frustum().setFromViewProjection(projection.clone().multiply(view));
const results = [15, 0].map((z) => frustum.containsPoint(new Vector3(0, 0, z)));
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[3]=**
```text
[true,false]
```

Test an axis-aligned box. The method takes the two corners.

**In[4]:=**
```ts
const projection = new Matrix4().setOrthographic(-1, 1, -1, 1, 0, 10);
const frustum = new Frustum().setFromViewProjection(projection);
const near = new Box3(new Vector3(0.5, 0.5, -5), new Vector3(3, 3, -4));
const far = new Box3(new Vector3(1.5, 0, -5), new Vector3(3, 3, -4));
const results = [near, far].map((box) => frustum.intersectsBox(box.min, box.max));
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[4]=**
```text
[true,false]
```

Set the planes directly. A normal that does not have unit length is normalized.

**In[5]:=**
```ts
const frustum = new Frustum().set(
  new Plane(new Vector3(2, 0, 0), 2),
  new Plane(new Vector3(-1, 0, 0), 1),
  new Plane(new Vector3(0, 1, 0), 1),
  new Plane(new Vector3(0, -1, 0), 1),
  new Plane(new Vector3(0, 0, -1), 1),
  new Plane(new Vector3(0, 0, 1), 1),
);
const left = Array.from(frustum.planes.slice(0, 4));
console.log(left, frustum.containsPoint(new Vector3(1, 1, 1)));
assert.deepEqual(left, [1, 0, 0, 1]);
assert.equal(frustum.containsPoint(new Vector3(1, 1, 1)), true);
```
**Out[5]=**
```text
[1,0,0,1] true
```

### Properties and Relations

Each plane gives a signed distance. The near plane is the fifth group.

**In[6]:=**
```ts
const projection = new Matrix4().setPerspective(Math.PI / 2, 1, 1, 10);
const [nx, ny, nz, d] = new Frustum().setFromViewProjection(projection).planes.slice(16, 20);
const distance = (p) => nx * p.x + ny * p.y + nz * p.z + d;
const values = [distance(new Vector3(0, 0, -3)), distance(new Vector3(0, 0, 0))];
console.log(values.map((value) => value.toFixed(3)).join(' '));
assert.ok(Math.abs(values[0] - 2) < 1e-9 && Math.abs(values[1] + 1) < 1e-9);
```
**Out[6]=**
```text
2.000 -1.000
```

`containsPoint(p)` gives the same result as `intersectsSphere(p, 0)`.

**In[7]:=**
```ts
const frustum = new Frustum().setFromViewProjection(new Matrix4().setPerspective(1, 1, 1, 10));
const points = [new Vector3(0, 0, -2), new Vector3(4, 0, -2), new Vector3(0, 0, -20)];
const same = points.every((p) => frustum.containsPoint(p) === frustum.intersectsSphere(p, 0));
console.log(same);
assert.equal(same, true);
```
**Out[7]=**
```text
true
```

### Possible Issues

A sphere near a corner can be accepted although it does not touch the frustum. Here the distance from the corner edge is 1.4142 and the radius is 1.2.

**In[8]:=**
```ts
const frustum = new Frustum().setFromViewProjection(new Matrix4().setOrthographic(-1, 1, -1, 1, 0, 2));
const center = new Vector3(2, 2, -1);
const accepted = frustum.intersectsSphere(center, 1.2);
const distance = center.distanceTo(new Vector3(1, 1, -1));
console.log(accepted, distance.toFixed(4));
assert.equal(accepted, true);
assert.ok(distance > 1.2);
assert.equal(distance.toFixed(4), '1.4142');
```
**Out[8]=**
```text
true 1.4142
```

A frustum that you did not set accepts everything, and so does a `NaN` position.

**In[9]:=**
```ts
const unset = new Frustum().containsPoint(new Vector3(99, 99, 99));
const ready = new Frustum().setFromViewProjection(new Matrix4().setPerspective(1, 1, 1, 10));
const unknown = ready.intersectsSphere(new Vector3(NaN, 0, 0), 1);
console.log(unset, unknown);
assert.equal(unset, true);
assert.equal(unknown, true);
```
**Out[9]=**
```text
true true
```

A box with a `NaN` coordinate can still be rejected. Here `min.x` is `NaN` in both boxes, but the first box is above the top plane.

**In[10]:=**
```ts
const frustum = new Frustum().setFromViewProjection(new Matrix4().setOrthographic(-1, 1, -1, 1, 0, 10));
const above = frustum.intersectsBox(new Vector3(NaN, 5, -5), new Vector3(1, 6, -4));
const level = frustum.intersectsBox(new Vector3(NaN, 0, -5), new Vector3(1, 1, -4));
console.log(above, level);
assert.equal(above, false);
assert.equal(level, true);
```
**Out[10]=**
```text
false true
```

`intersectsBox` does not take a `Box3`. A call with one argument throws a `TypeError`.

**In[11]:=**
```ts
const box = new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1));
let name = '';
try {
  new Frustum().intersectsBox(box);
} catch (e) {
  name = e.name;
}
console.log(name);
assert.equal(name, 'TypeError');
```
**Out[11]=**
```text
TypeError
```

## See Also

[`Matrix4`](../matrices/Matrix4.md) · [`DepthRange`](../matrices/DepthRange.md) · [`Plane`](Plane.md) · [`Sphere`](Sphere.md) · [`Box3`](Box3.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/frustum.ts#L72`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/frustum.ts#L72)

<!-- END GENERATED -->
