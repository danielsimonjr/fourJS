[fourJS Reference](../../index.md) / [Geometry](index.md) / Plane

# Plane

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/plane.ts:12`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/plane.ts#L12)

**Usage**

```ts
new Plane(normal = new Vector3(1, 0, 0), constant = 0)
```

`Plane` is a mutable oriented plane that contains every point `p` with `normal · p + constant = 0`.

## Import

```ts
import { Plane } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Plane } from 'fourJS/math';
import { Plane } from '@fourjs/math';
```

## Details

- For a unit normal, `constant` is minus the signed distance from the origin to the plane along the normal. The plane y = 3 with the normal +Y has the constant -3.
- `distanceToPoint` is positive on the side to which the normal points. `distanceToPoint` and `projectPoint` also accept a normal that does not have unit length, unless its squared length underflows or overflows.
- `setFromCoplanarPoints(a, b, c)` makes a normal by the right-hand rule. The normal usually has unit length: the points are counter-clockwise when the normal points toward you. When the calculated cross product is exactly zero, the normal is zero. Points on one line can give this result, but with fractional coordinates rounding can give a meaningless unit normal instead.
- `intersectLine(line, target)` tests the finite segment. It writes the point and returns `target`, or returns `null`. When the segment lies in the plane, the result is its start point.
- `intersectsLine(line, includeContact = true)` returns a boolean. When `includeContact` is false, the ends must be on opposite sides of the plane.
- `applyMatrix4(m)` is for an affine matrix. It transforms the normal with the inverse transpose and usually gives a unit normal. A singular matrix gives a zero normal. A very small or very large scale can also give a zero or `NaN` normal.
- The constructor keeps the normal vector that you give it. `set`, `copy` and `fromJSON` copy the coordinates into the existing vector.
- `equals` compares the numbers. The same plane with a scaled or opposite normal is not equal.

### TypeScript signatures

```ts
class Plane
new Plane(normal?: Vector3, constant?: number): Plane
```

## Public Members

<a id="member-isplane"></a>
- `readonly isPlane: true` — Always `true`. Identifies a plane.
<a id="member-normal"></a>
- `normal: Vector3` — The normal vector. The constructor defaults it to +X and keeps the vector that you give it.
<a id="member-constant"></a>
- `constant: number` — The constant of the plane equation. The constructor defaults it to 0.
<a id="member-tojson"></a>
- `toJSON(): { normal: number[]; constant: number; }` — Returns the normal as an array and the constant.
<a id="member-fromjson"></a>
- `fromJSON(data: { normal: ArrayLike<number>; constant: number; }): Plane` — Reads the format of `toJSON` into the existing normal vector.
<a id="member-set"></a>
- `set(normal: Vector3, constant: number): Plane` — Copies a normal into the existing vector and sets the constant.
<a id="member-setcomponents"></a>
- `setComponents(x: number, y: number, z: number, constant: number): Plane` — Sets the three components of the normal and the constant.
<a id="member-setfromnormalandcoplanarpoint"></a>
- `setFromNormalAndCoplanarPoint(normal: Vector3, p: Vector3): Plane` — Sets the plane with a given normal through a given point.
<a id="member-setfromcoplanarpoints"></a>
- `setFromCoplanarPoints(a: Vector3, b: Vector3, c: Vector3): Plane` — Sets the plane through three points, with a normal by the right-hand rule that usually has unit length.
<a id="member-copy"></a>
- `copy(other: Plane): Plane` — Copies the normal and the constant of another plane.
<a id="member-clone"></a>
- `clone(): Plane` — Returns a new plane with a new normal vector.
<a id="member-normalize"></a>
- `normalize(): Plane` — Divides the normal and the constant by the length of the normal, which usually gives a unit normal. A zero normal does not change.
<a id="member-negate"></a>
- `negate(): Plane` — Reverses the normal and the sign of the constant.
<a id="member-distancetopoint"></a>
- `distanceToPoint(p: Vector3): number` — Returns the signed distance from the plane to a point, positive on the side of the normal.
<a id="member-distancetosphere"></a>
- `distanceToSphere(sphere: { readonly center: Vector3; readonly radius: number; }): number` — Returns the signed distance to the center of a sphere minus its radius.
<a id="member-projectpoint"></a>
- `projectPoint(p: Vector3, target: Vector3): Vector3` — Writes the closest point of the plane to `target`.
<a id="member-coplanarpoint"></a>
- `coplanarPoint(target: Vector3): Vector3` — Writes the point of the plane that is closest to the origin to `target`.
<a id="member-intersectline"></a>
- `intersectLine(line: Line3, target: Vector3): Vector3 | null` — Writes the intersection with a segment to `target` and returns it, or returns `null`.
<a id="member-intersectsline"></a>
- `intersectsLine(line: Line3, includeContact?: boolean): boolean` — Returns true when a segment touches or crosses the plane, or only when it crosses if `includeContact` is false.
<a id="member-intersectsbox"></a>
- `intersectsBox(box: { readonly min: Vector3; readonly max: Vector3; }): boolean` — Returns true when an axis-aligned box touches or crosses the plane. An empty box gives false.
<a id="member-intersectssphere"></a>
- `intersectsSphere(sphere: { readonly center: Vector3; readonly radius: number; }): boolean` — Returns true when a sphere touches or crosses the plane.
<a id="member-applymatrix4"></a>
- `applyMatrix4(m: Matrix4, n?: Matrix3): Plane` — Transforms the plane by an affine matrix. The optional second argument is a normal matrix that you calculated before.
<a id="member-translate"></a>
- `translate(offset: Vector3): Plane` — Moves the plane by an offset.
<a id="member-equals"></a>
- `equals(other: Plane): boolean` — Returns true when the normal and the constant are exactly equal.

## Examples

Additional imports for these examples

```ts
import { Plane, Vector3, Line3, Matrix4, Box3, Sphere } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Make the plane y = 3 and measure signed distances.

**In[1]:=**
```ts
const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(0, 1, 0), new Vector3(5, 3, 0));
const above = plane.distanceToPoint(new Vector3(0, 5, 0));
const below = plane.distanceToPoint(new Vector3(0, 0, 0));
console.log(plane.constant, above, below);
assert.equal(plane.constant, -3);
assert.equal(above, 2);
assert.equal(below, -3);
```
**Out[1]=**
```text
-3 2 -3
```

Make a plane from three points. The points are counter-clockwise when you look from +Z.

**In[2]:=**
```ts
const plane = new Plane().setFromCoplanarPoints(new Vector3(0, 0, 1), new Vector3(1, 0, 1), new Vector3(0, 1, 1));
console.log(plane.normal.toArray(), plane.constant);
assert.deepEqual(plane.normal.toArray(), [0, 0, 1]);
assert.equal(plane.constant, -1);
```
**Out[2]=**
```text
[0,0,1] -1
```

### Scope

Project a point, and find where a segment crosses the plane.

**In[3]:=**
```ts
const plane = new Plane(new Vector3(0, 1, 0), -1);
const projected = plane.projectPoint(new Vector3(2, 5, 3), new Vector3()).toArray();
const crossing = plane.intersectLine(new Line3(new Vector3(0, 0, 0), new Vector3(0, 4, 0)), new Vector3()).toArray();
const miss = plane.intersectLine(new Line3(new Vector3(0, 2, 0), new Vector3(0, 4, 0)), new Vector3());
console.log(projected, crossing, miss);
assert.deepEqual(projected, [2, 1, 3]);
assert.deepEqual(crossing, [0, 1, 0]);
assert.equal(miss, null);
```
**Out[3]=**
```text
[2,1,3] [0,1,0] null
```

Test a box and spheres. Contact is an intersection.

**In[4]:=**
```ts
const plane = new Plane(new Vector3(0, 1, 0), -1);
const box = plane.intersectsBox(new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1)));
const spheres = [1, 2].map((radius) => plane.intersectsSphere(new Sphere(new Vector3(0, 3, 0), radius)));
console.log(box, spheres);
assert.equal(box, true);
assert.deepEqual(spheres, [false, true]);
```
**Out[4]=**
```text
true [false,true]
```

Transform a plane. A scale of 2 along Y moves y = 1 to y = 2.

**In[5]:=**
```ts
const plane = new Plane(new Vector3(0, 1, 0), -1).applyMatrix4(new Matrix4().makeScale(1, 2, 1));
console.log(plane.normal.toArray(), plane.constant);
assert.deepEqual(plane.normal.toArray(), [0, 1, 0]);
assert.equal(plane.constant, -2);
```
**Out[5]=**
```text
[0,1,0] -2
```

### Properties and Relations

A normal that does not have unit length describes the same plane and gives the same distance.

**In[6]:=**
```ts
const scaled = new Plane(new Vector3(0, 2, 0), -6);
const before = scaled.distanceToPoint(new Vector3(0, 5, 0));
const unit = scaled.clone().normalize();
const after = unit.distanceToPoint(new Vector3(0, 5, 0));
console.log(before, after, unit.normal.y, unit.constant);
assert.deepEqual([before, after], [2, 2]);
assert.equal(unit.normal.y, 1);
assert.equal(unit.constant, -3);
```
**Out[6]=**
```text
2 2 1 -3
```

`negate` keeps the plane and changes the sign of every distance.

**In[7]:=**
```ts
const plane = new Plane(new Vector3(0, 0, 1), -2);
const p = new Vector3(1, 1, 5);
const distances = [plane.distanceToPoint(p), plane.clone().negate().distanceToPoint(p)];
console.log(distances);
assert.deepEqual(distances, [3, -3]);
```
**Out[7]=**
```text
[3,-3]
```

A segment that ends on the plane touches it but does not cross it.

**In[8]:=**
```ts
const plane = new Plane(new Vector3(0, 1, 0), -1);
const line = new Line3(new Vector3(0, 0, 0), new Vector3(0, 1, 0));
const results = [plane.intersectsLine(line), plane.intersectsLine(line, false)];
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[8]=**
```text
[true,false]
```

### Possible Issues

The constant has the opposite sign of the position along the normal. `new Plane(up, 3)` is the plane y = -3.

**In[9]:=**
```ts
const point = new Plane(new Vector3(0, 1, 0), 3).coplanarPoint(new Vector3());
console.log(point.y);
assert.equal(point.y, -3);
```
**Out[9]=**
```text
-3
```

Three points on one line do not define a plane. Here the normal is zero and the distance is `NaN`, without an error.

**In[10]:=**
```ts
const plane = new Plane().setFromCoplanarPoints(new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(2, 0, 0));
const length = plane.normal.length();
const distance = plane.distanceToPoint(new Vector3(0, 1, 0));
console.log(length, String(distance));
assert.equal(length, 0);
assert.equal(Number.isNaN(distance), true);
```
**Out[10]=**
```text
0 NaN
```

With fractional coordinates, rounding can hide that the points are on one line. The result is then a unit normal without meaning.

**In[11]:=**
```ts
const p = new Vector3(0.1, 0.1, 0.3);
const plane = new Plane().setFromCoplanarPoints(new Vector3(0, 0, 0), p, p.clone().scale(3));
const length = plane.normal.length();
console.log(length.toFixed(3));
assert.ok(Math.abs(length - 1) < 1e-12);
```
**Out[11]=**
```text
1.000
```

`equals` is false for the same plane with a scaled normal. Normalize both planes first.

**In[12]:=**
```ts
const a = new Plane(new Vector3(0, 1, 0), -3);
const b = new Plane(new Vector3(0, 2, 0), -6);
const results = [a.equals(b), a.equals(b.clone().normalize())];
console.log(results);
assert.deepEqual(results, [false, true]);
```
**Out[12]=**
```text
[false,true]
```

## See Also

[`Line3`](Line3.md) · [`Ray`](Ray.md) · [`Triangle`](Triangle.md) · [`Frustum`](Frustum.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/plane.ts#L12`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/plane.ts#L12)

<!-- END GENERATED -->
