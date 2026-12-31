[fourJS Reference](../../index.md) / [Geometry](index.md) / OBB

# OBB

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/obb.ts:37`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/obb.ts#L37)

**Usage**

```ts
new OBB(center = new Vector3(), halfSize = new Vector3(), rotation = new Matrix3())
```

`OBB` is a mutable oriented box, given by its center, its half-size along each local axis and a rotation matrix. The surface is part of the box.

## Import

```ts
import { OBB } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { OBB } from 'fourJS/math';
import { OBB } from '@fourjs/math';
```

## Details

- The columns of `rotation` are the local X, Y and Z axes of the box in world space. They must be perpendicular and have unit length; the class does not check this.
- `rotation` is a `Matrix3`, not a quaternion. To build it from an angle in radians, use `new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(angle))`.
- `halfSize` holds half of each edge length. `getSize` gives the full edge lengths.
- A negative half-size on an axis means an empty box. The default box has zero size and is not empty; it contains its center. For an empty box, `clampPoint` gives `NaN` coordinates.
- The constructor keeps the objects that you give it. `set` and `copy` copy the values into the existing objects, and `clone` makes new ones.
- `intersectsOBB(box, epsilon = Number.EPSILON)` tests fifteen separating axes. Boxes that touch overlap. `epsilon` is a relative tolerance.
- `rayParameter` returns the ray parameter of the hit, or -1 for a miss. The unit is the length of the direction vector. When the origin is inside the box, it returns 0, or the exit point when `surface` is true. `intersectRay` gives the first point on the surface, which is the exit point when the origin is inside.
- `applyMatrix4(m)` is exact for a rotation, a translation and a scale along the local axes of the box. For a shear, or a non-uniform scale of a turned box, the result is a larger box that contains the transformed box.

### TypeScript signatures

```ts
class OBB
new OBB(center?: Vector3, halfSize?: Vector3, rotation?: Matrix3): OBB
```

## Public Members

<a id="member-center"></a>
- `center: Vector3` — The center of the box. The constructor keeps the vector that you give it.
<a id="member-halfsize"></a>
- `halfSize: Vector3` — Half of the edge length along each local axis. A negative component means an empty box.
<a id="member-rotation"></a>
- `rotation: Matrix3` — The rotation matrix. Its columns are the local axes of the box, and they must be perpendicular and have unit length.
<a id="member-set"></a>
- `set(center: Vector3, halfSize: Vector3, rotation: Matrix3): OBB` — Copies a center, a half-size and a rotation into the existing objects.
<a id="member-copy"></a>
- `copy(box: OBB): OBB` — Copies the values of another oriented box.
<a id="member-clone"></a>
- `clone(): OBB` — Returns a new box with new center, half-size and rotation objects.
<a id="member-equals"></a>
- `equals(box: OBB): boolean` — Returns true when all values are exactly equal.
<a id="member-isempty"></a>
- `isEmpty(): boolean` — Returns true when a component of `halfSize` is negative.
<a id="member-getsize"></a>
- `getSize(out: Vector3): Vector3` — Writes the full edge lengths to `out`, or `(0, 0, 0)` for an empty box.
<a id="member-frombox3"></a>
- `fromBox3(box: Box3): OBB` — Sets the box to an axis-aligned box, with the identity rotation.
<a id="member-getboundingbox"></a>
- `getBoundingBox(out: Box3): Box3` — Writes the smallest axis-aligned box around the oriented box to `out`.
<a id="member-containspoint"></a>
- `containsPoint(point: Vector3): boolean` — Returns true for a point inside the box or on its surface.
<a id="member-clamppoint"></a>
- `clampPoint(point: Vector3, target: Vector3): Vector3` — Writes the closest point of the box to `target`. An empty box gives `NaN` coordinates.
<a id="member-intersectssphere"></a>
- `intersectsSphere(sphere: { center: Vector3; radius: number; }): boolean` — Returns true when the box and a sphere overlap or touch.
<a id="member-intersectsplane"></a>
- `intersectsPlane(plane: { normal: Vector3; constant: number; }): boolean` — Returns true when the box touches or crosses the plane `normal · p + constant = 0`.
<a id="member-intersectsobb"></a>
- `intersectsOBB(box: OBB, epsilon?: number): boolean` — Returns true when two oriented boxes overlap or touch.
<a id="member-intersectsbox3"></a>
- `intersectsBox3(box: Box3): boolean` — Returns true when the box and an axis-aligned box overlap or touch.
<a id="member-rayparameter"></a>
- `rayParameter(origin: Vector3, rayDirection: Vector3, surface?: boolean): number` — Returns the ray parameter of the hit, or -1 for a miss. An origin inside the box gives 0 unless `surface` is true.
<a id="member-intersectray"></a>
- `intersectRay(ray: Ray, target: Vector3): Vector3 | null` — Writes the first surface point on the ray to `target` and returns it, or returns `null` for a miss.
<a id="member-intersectsray"></a>
- `intersectsRay(ray: Ray): boolean` — Returns true when the ray touches or enters the box, or starts inside it.
<a id="member-applymatrix4"></a>
- `applyMatrix4(matrix: Matrix4): OBB` — Transforms the box by an affine matrix and fits it to the transformed corners.

## Examples

Additional imports for these examples

```ts
import { OBB, Vector3, Matrix3, Matrix4, Box3, Ray } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Turn a long box by 30 degrees about +Z. A positive angle turns +X toward +Y.

**In[1]:=**
```ts
const angle = Math.PI / 6;
const rotation = new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(angle));
const box = new OBB(new Vector3(), new Vector3(2, 0.1, 0.1), rotation);
const along = (a) => new Vector3(1.9 * Math.cos(a), 1.9 * Math.sin(a), 0);
const results = [box.containsPoint(along(angle)), box.containsPoint(along(-angle))];
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[1]=**
```text
[true,false]
```

Make an oriented box from an axis-aligned box.

**In[2]:=**
```ts
const box = new OBB().fromBox3(new Box3(new Vector3(2, -1, -1), new Vector3(4, 1, 3)));
const size = box.getSize(new Vector3()).toArray();
console.log(box.center.toArray(), box.halfSize.toArray(), size);
assert.deepEqual(box.center.toArray(), [3, 0, 1]);
assert.deepEqual(box.halfSize.toArray(), [1, 1, 2]);
assert.deepEqual(size, [2, 2, 4]);
```
**Out[2]=**
```text
[3,0,1] [1,1,2] [2,2,4]
```

### Scope

Get the axis-aligned box around a turned box.

**In[3]:=**
```ts
const rotation = new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(Math.PI / 4));
const bounds = new OBB(new Vector3(), new Vector3(1, 1, 1), rotation).getBoundingBox(new Box3());
console.log(bounds.max.toArray().map((c) => c.toFixed(4)).join(' '));
assert.ok(bounds.max.equalsApprox(new Vector3(Math.SQRT2, Math.SQRT2, 1), 1e-12));
assert.equal(bounds.max.z, 1);
```
**Out[3]=**
```text
1.4142 1.4142 1.0000
```

Find the first hit of a ray. The parameter counts lengths of the direction vector.

**In[4]:=**
```ts
const box = new OBB(new Vector3(), new Vector3(1, 1, 1));
const ray = new Ray(new Vector3(-5, 0, 0), new Vector3(2, 0, 0));
const t = box.rayParameter(ray.origin, ray.direction);
const hit = box.intersectRay(ray, new Vector3()).toArray();
console.log(t, hit);
assert.equal(t, 2);
assert.deepEqual(hit, [-1, 0, 0]);
```
**Out[4]=**
```text
2 [-1,0,0]
```

Move and scale a box with a matrix.

**In[5]:=**
```ts
const m = new Matrix4().makeTranslation(10, 0, 0).scale(new Vector3(2, 3, 4));
const box = new OBB(new Vector3(1, 0, 0), new Vector3(1, 1, 1)).applyMatrix4(m);
console.log(box.center.toArray(), box.halfSize.toArray());
assert.deepEqual(box.center.toArray(), [12, 0, 0]);
assert.deepEqual(box.halfSize.toArray(), [2, 3, 4]);
```
**Out[5]=**
```text
[12,0,0] [2,3,4]
```

### Properties and Relations

Two oriented boxes can be separate although their axis-aligned bounds overlap.

**In[6]:=**
```ts
const rotation = new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(Math.PI / 4));
const a = new OBB(new Vector3(), new Vector3(1, 1, 1));
const b = new OBB(new Vector3(2.2, 2.2, 0), new Vector3(1, 1, 1), rotation);
const boundsOverlap = a.getBoundingBox(new Box3()).intersectsBox(b.getBoundingBox(new Box3()));
const overlap = a.intersectsOBB(b);
console.log(boundsOverlap, overlap);
assert.equal(boundsOverlap, true);
assert.equal(overlap, false);
```
**Out[6]=**
```text
true false
```

A rotation matrix that you apply to an unturned box becomes its `rotation`.

**In[7]:=**
```ts
const m = new Matrix4().makeRotationX(0.7);
const box = new OBB(new Vector3(), new Vector3(1, 2, 3)).applyMatrix4(m);
const sameRotation = box.rotation.equalsApprox(new Matrix3().setFromMatrix4(m), 1e-12);
const sameSize = box.halfSize.equalsApprox(new Vector3(1, 2, 3), 1e-12);
console.log(sameRotation, sameSize);
assert.equal(sameRotation, true);
assert.equal(sameSize, true);
```
**Out[7]=**
```text
true true
```

### Possible Issues

From an origin inside the box, `rayParameter` returns 0, but `intersectRay` gives the exit point.

**In[8]:=**
```ts
const box = new OBB(new Vector3(), new Vector3(1, 1, 1));
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const t = box.rayParameter(ray.origin, ray.direction);
const exit = box.intersectRay(ray, new Vector3()).toArray();
console.log(t, exit);
assert.equal(t, 0);
assert.deepEqual(exit, [1, 0, 0]);
```
**Out[8]=**
```text
0 [1,0,0]
```

A non-uniform scale of a turned box gives a larger box. The volume should change from 8 to 16, but the box has a volume of 25.6.

**In[9]:=**
```ts
const rotation = new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(Math.PI / 4));
const box = new OBB(new Vector3(), new Vector3(1, 1, 1), rotation);
const volume = (b) => b.halfSize.x * b.halfSize.y * b.halfSize.z * 8;
const scale = new Matrix4().makeScale(2, 1, 1);
const before = volume(box);
const exact = before * scale.determinant();
box.applyMatrix4(scale);
const after = volume(box);
console.log(before, exact, after.toFixed(3));
assert.equal(before, 8);
assert.equal(exact, 16);
assert.ok(Math.abs(after - 25.6) < 1e-9);
```
**Out[9]=**
```text
8 16 25.600
```

An empty box has no closest point. `clampPoint` gives `NaN` coordinates.

**In[10]:=**
```ts
const empty = new OBB().fromBox3(new Box3());
const closest = empty.clampPoint(new Vector3(1, 2, 3), new Vector3());
console.log(empty.isEmpty(), Number.isNaN(closest.x));
assert.equal(empty.isEmpty(), true);
assert.equal(Number.isNaN(closest.x), true);
```
**Out[10]=**
```text
true true
```

## See Also

[`Box3`](Box3.md) · [`Matrix3`](../matrices/Matrix3.md) · [`Ray`](Ray.md) · [`Plane`](Plane.md) · [`rayBoxParameter`](rayBoxParameter.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/obb.ts#L37`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/obb.ts#L37)

<!-- END GENERATED -->
