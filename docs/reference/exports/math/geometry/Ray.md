[fourJS Reference](../../index.md) / [Geometry](index.md) / Ray

# Ray

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/ray.ts:25`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/ray.ts#L25)

**Usage**

```ts
new Ray(origin = new Vector3(), direction = new Vector3(0, 0, -1))
```

`Ray` is a mutable half-line that starts at `origin` and contains the points `origin + t * direction` for `t` of 0 or more.

## Import

```ts
import { Ray } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Ray } from 'fourJS/math';
import { Ray } from '@fourjs/math';
```

## Details

- The class does not normalize `direction`. The parameter `t` counts lengths of the direction vector, so it is a distance only for a unit direction.
- `lookAt(point)` sets the direction from the origin to a point, and usually gives it unit length. When the point is the origin, the direction becomes zero. When the squared length underflows, the direction can have a length that is not 1.
- The `intersect...` methods write the hit point to `target` and return it, or return `null`. The `intersects...` methods return a boolean.
- `intersectBox` and `intersectSphere` find the surface. When the origin is inside, they give the exit point. `intersectsBox` and `intersectsSphere` test the solid, so they are true for an origin inside.
- `distanceToPlane(plane)` returns the parameter `t`, not a distance. It is 0 when the origin is on the plane, and `null` when the ray does not reach the plane.
- `intersectTriangle(a, b, c, backfaceCulling, target)` finds hits on both faces, or only on the front face when `backfaceCulling` is true. On the front side the vertices are counter-clockwise.
- `closestPointToPoint` and the distance methods use only the forward half-line. For a point behind the ray, the closest point is the origin.
- `applyMatrix4(m)` is for an affine matrix. It does not normalize the direction, so a hit has the same `t` before and after the transform.
- The constructor keeps the vectors that you give it. `set` and `copy` copy the coordinates into the existing vectors, and `clone` makes new ones.

### TypeScript signatures

```ts
class Ray
new Ray(origin?: Vector3, direction?: Vector3): Ray
```

## Public Members

<a id="member-origin"></a>
- `origin: Vector3` — The start point. The constructor keeps the vector that you give it.
<a id="member-direction"></a>
- `direction: Vector3` — The direction. The constructor defaults it to -Z and does not normalize it.
<a id="member-set"></a>
- `set(origin: Vector3, direction: Vector3): Ray` — Copies an origin and a direction into the existing vectors.
<a id="member-copy"></a>
- `copy(ray: Ray): Ray` — Copies the origin and the direction of another ray.
<a id="member-clone"></a>
- `clone(): Ray` — Returns a new ray with new vectors.
<a id="member-equals"></a>
- `equals(ray: Ray): boolean` — Returns true when the origin and the direction are exactly equal.
<a id="member-at"></a>
- `at(t: number, target: Vector3): Vector3` — Writes the point at the parameter `t` to `target`. A negative `t` gives a point behind the origin.
<a id="member-lookat"></a>
- `lookAt(point: Vector3): Ray` — Sets the direction from the origin to a point. It usually has unit length.
<a id="member-recast"></a>
- `recast(t: number): Ray` — Moves the origin to the point at the parameter `t`.
<a id="member-applymatrix4"></a>
- `applyMatrix4(matrix: Matrix4): Ray` — Transforms the origin as a point and the direction as a direction, without normalization.
<a id="member-closestpointtopoint"></a>
- `closestPointToPoint(point: Vector3, target: Vector3): Vector3` — Writes the closest point of the ray to `target`.
<a id="member-distancesqtopoint"></a>
- `distanceSqToPoint(point: Vector3): number` — Returns the squared distance from the ray to a point.
<a id="member-distancetopoint"></a>
- `distanceToPoint(point: Vector3): number` — Returns the distance from the ray to a point.
<a id="member-distancesqtosegment"></a>
- `distanceSqToSegment(start: Vector3, end: Vector3, pointOnRay?: Vector3, pointOnSegment?: Vector3): number` — Returns the squared distance from the ray to a finite segment, and writes the two closest points to the optional vectors.
<a id="member-intersectbox"></a>
- `intersectBox(box: BoxBounds, target: Vector3): Vector3 | null` — Writes the first surface point of an axis-aligned box to `target` and returns it, or returns `null`.
<a id="member-intersectsbox"></a>
- `intersectsBox(box: BoxBounds): boolean` — Returns true when the ray touches or enters an axis-aligned box, or starts inside it.
<a id="member-intersectsphere"></a>
- `intersectSphere(sphere: SphereBounds, target: Vector3): Vector3 | null` — Writes the first surface point of a sphere to `target` and returns it, or returns `null`.
<a id="member-intersectssphere"></a>
- `intersectsSphere(sphere: SphereBounds): boolean` — Returns true when the ray touches or enters a sphere, or starts inside it.
<a id="member-distancetoplane"></a>
- `distanceToPlane(plane: PlaneEquation): number | null` — Returns the parameter `t` at which the ray meets the plane, or `null`.
<a id="member-intersectplane"></a>
- `intersectPlane(plane: PlaneEquation, target: Vector3): Vector3 | null` — Writes the point at which the ray meets the plane to `target` and returns it, or returns `null`.
<a id="member-intersectsplane"></a>
- `intersectsPlane(plane: PlaneEquation): boolean` — Returns true when the ray meets the plane.
<a id="member-intersecttriangle"></a>
- `intersectTriangle(a: Vector3, b: Vector3, c: Vector3, backfaceCulling: boolean, target: Vector3): Vector3 | null` — Writes the hit point on a triangle to `target` and returns it, or returns `null`. Back faces are ignored when `backfaceCulling` is true.

## Examples

Additional imports for these examples

```ts
import { Ray, Vector3, Matrix4, Plane, Box3, Sphere } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Find the first point on a sphere. The default direction is -Z.

**In[1]:=**
```ts
const ray = new Ray();
const hit = ray.intersectSphere(new Sphere(new Vector3(0, 0, -10), 2), new Vector3()).toArray();
console.log(hit);
assert.deepEqual(hit, [0, 0, -8]);
```
**Out[1]=**
```text
[0,0,-8]
```

Aim the ray at a point, and move along it.

**In[2]:=**
```ts
const ray = new Ray(new Vector3(1, 1, 0)).lookAt(new Vector3(4, 5, 0));
const p = ray.at(10, new Vector3());
console.log(p.toArray().map((c) => c.toFixed(3)).join(' '));
assert.ok(p.equalsApprox(new Vector3(7, 9, 0), 1e-12));
assert.ok(Math.abs(ray.direction.length() - 1) < 1e-12);
```
**Out[2]=**
```text
7.000 9.000 0.000
```

### Scope

Find the hit point on a box. A box behind the ray gives `null`.

**In[3]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const ray = new Ray(new Vector3(5, 0, 0), new Vector3(-1, 0, 0));
const hit = ray.intersectBox(box, new Vector3()).toArray();
const behind = new Ray(new Vector3(5, 0, 0), new Vector3(1, 0, 0)).intersectBox(box, new Vector3());
console.log(hit, behind);
assert.deepEqual(hit, [1, 0, 0]);
assert.equal(behind, null);
```
**Out[3]=**
```text
[1,0,0] null
```

Find the hit point on a triangle. The ray arrives at the back face, which culling ignores.

**In[4]:=**
```ts
const [a, b, c] = [new Vector3(-1, -1, 0), new Vector3(1, -1, 0), new Vector3(0, 1, 0)];
const ray = new Ray(new Vector3(0, 0, -5), new Vector3(0, 0, 1));
const both = ray.intersectTriangle(a, b, c, false, new Vector3());
const culled = ray.intersectTriangle(a, b, c, true, new Vector3());
console.log(both.distanceTo(ray.origin), culled);
assert.equal(both.distanceTo(ray.origin), 5);
assert.equal(culled, null);
```
**Out[4]=**
```text
5 null
```

Find the distance to a finite segment and the two closest points.

**In[5]:=**
```ts
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const [onRay, onSegment] = [new Vector3(), new Vector3()];
const squared = ray.distanceSqToSegment(new Vector3(3, -1, 2), new Vector3(3, 1, 2), onRay, onSegment);
console.log(squared, onRay.toArray(), onSegment.toArray());
assert.equal(squared, 4);
assert.deepEqual(onRay.toArray(), [3, 0, 0]);
assert.deepEqual(onSegment.toArray(), [3, 0, 2]);
```
**Out[5]=**
```text
4 [3,0,0] [3,0,2]
```

### Properties and Relations

A transform keeps the parameter `t` of a point.

**In[6]:=**
```ts
const m = new Matrix4().makeTranslation(1, 2, 3).scale(new Vector3(2, 2, 2));
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const before = ray.at(5, new Vector3()).applyMatrix4(m).toArray();
const after = ray.clone().applyMatrix4(m).at(5, new Vector3()).toArray();
console.log(before, after);
assert.deepEqual(before, [11, 2, 3]);
assert.deepEqual(after, [11, 2, 3]);
```
**Out[6]=**
```text
[11,2,3] [11,2,3]
```

The closest point is on the half-line. For a point behind the ray, it is the origin.

**In[7]:=**
```ts
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const ahead = ray.closestPointToPoint(new Vector3(4, 3, 0), new Vector3()).toArray();
const behind = ray.closestPointToPoint(new Vector3(-4, 3, 0), new Vector3()).toArray();
const distances = [new Vector3(4, 3, 0), new Vector3(-4, 3, 0)].map((p) => ray.distanceToPoint(p));
console.log(ahead, behind, distances);
assert.deepEqual(ahead, [4, 0, 0]);
assert.deepEqual(behind, [0, 0, 0]);
assert.deepEqual(distances, [3, 5]);
```
**Out[7]=**
```text
[4,0,0] [0,0,0] [3,5]
```

### Possible Issues

`distanceToPlane` returns the parameter `t`. For a direction with a length of 2, it is half of the distance.

**In[8]:=**
```ts
const plane = new Plane(new Vector3(1, 0, 0), -10);
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(2, 0, 0));
const t = ray.distanceToPlane(plane);
const distance = t * ray.direction.length();
console.log(t, distance);
assert.equal(t, 5);
assert.equal(distance, 10);
```
**Out[8]=**
```text
5 10
```

From inside a box, `intersectBox` gives the exit point, not the origin.

**In[9]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const inside = ray.intersectsBox(box);
const exit = ray.intersectBox(box, new Vector3()).toArray();
console.log(inside, exit);
assert.equal(inside, true);
assert.deepEqual(exit, [1, 0, 0]);
```
**Out[9]=**
```text
true [1,0,0]
```

`lookAt` with the origin as the target gives a zero direction. The ray then has no surface point on a sphere, although its origin is inside.

**In[10]:=**
```ts
const ray = new Ray(new Vector3(1, 1, 1)).lookAt(new Vector3(1, 1, 1));
const hit = ray.intersectSphere(new Sphere(new Vector3(1, 1, 1), 2), new Vector3());
console.log(ray.direction.toArray(), hit);
assert.deepEqual(ray.direction.toArray(), [0, 0, 0]);
assert.equal(hit, null);
```
**Out[10]=**
```text
[0,0,0] null
```

## See Also

[`rayBoxParameter`](rayBoxParameter.md) · [`rayTriangleParameter`](rayTriangleParameter.md) · [`Line3`](Line3.md) · [`Plane`](Plane.md) · [`Box3`](Box3.md) · [`Sphere`](Sphere.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/ray.ts#L25`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/ray.ts#L25)

<!-- END GENERATED -->
