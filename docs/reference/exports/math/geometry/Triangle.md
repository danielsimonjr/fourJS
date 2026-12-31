[fourJS Reference](../../index.md) / [Geometry](index.md) / Triangle

# Triangle

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/triangle.ts:15`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/triangle.ts#L15)

**Usage**

```ts
new Triangle(a = new Vector3(), b = new Vector3(), c = new Vector3())
```

`Triangle` is a mutable 3D triangle with the vertices `a`, `b` and `c`. It calculates areas, normals, barycentric coordinates and closest points.

## Import

```ts
import { Triangle } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Triangle } from 'fourJS/math';
import { Triangle } from '@fourjs/math';
```

## Details

- The normal is the vector along `(b - a) x (c - a)`. It usually has unit length. When it points toward you, the vertices are counter-clockwise.
- `isFrontFacing(direction)` is true when a ray along `direction` goes against the normal, so that it arrives at the front face.
- `getBarycoord(p, target)` writes the weights of `a`, `b` and `c` to `x`, `y` and `z`. The weights add up to 1. For a point outside the plane they are the weights of its projection on the plane.
- `containsPoint(p)` tests the projection of `p` on the plane of the triangle. It does not test the distance from the plane.
- `closestPointToPoint(p, target)` gives the closest point on the face, an edge or a vertex. For a triangle without area it gives a correct point only when rounding does not hide that the area is zero.
- A triangle whose calculated cross product is exactly zero gives a zero normal. When the determinant of the barycentric equations is 0 or less, `getBarycoord` and `getInterpolation` return `null` and set the target to zero, and `containsPoint` returns false. Rounding can hide a triangle without area from both tests.
- `getInterpolation(p, a, b, c, target)` interpolates three values of type `Vector2`, `Vector3` or `Vector4` with the weights of `p`.
- The constructor keeps the vectors that you give it. `set` and `copy` copy the coordinates into the existing vectors, and `clone` makes new ones.

### TypeScript signatures

```ts
class Triangle
new Triangle(a?: Vector3, b?: Vector3, c?: Vector3): Triangle
```

## Public Members

<a id="member-static-getinterpolatedattribute"></a>
- `static getInterpolatedAttribute<T extends { x: number; y: number; set(...components: number[]): unknown; }>(attribute: { getComponent(index: number, component: number): number; }, i0: number, i1: number, i2: number, weights: Vector3, target: T): T` — Interpolates the components of three attribute elements with given barycentric weights, and writes the result to `target`.
<a id="member-a"></a>
- `a: Vector3` — The first vertex. The constructor keeps the vector that you give it.
<a id="member-b"></a>
- `b: Vector3` — The second vertex. The constructor keeps the vector that you give it.
<a id="member-c"></a>
- `c: Vector3` — The third vertex. The constructor keeps the vector that you give it.
<a id="member-set"></a>
- `set(a: Vector3, b: Vector3, c: Vector3): Triangle` — Copies three points into the existing vectors.
<a id="member-setfrompointsandindices"></a>
- `setFromPointsAndIndices(points: readonly Vector3[], i0: number, i1: number, i2: number): Triangle` — Copies three points of an array, selected by index.
<a id="member-setfromattributeandindices"></a>
- `setFromAttributeAndIndices(attribute: Parameters<Vector3["fromBufferAttribute"]>[0], i0: number, i1: number, i2: number): Triangle` — Reads three positions of an attribute, selected by index, through `getX`, `getY` and `getZ`.
<a id="member-copy"></a>
- `copy(other: Triangle): Triangle` — Copies the vertices of another triangle.
<a id="member-clone"></a>
- `clone(): Triangle` — Returns a new triangle with new vertex vectors.
<a id="member-getnormal"></a>
- `getNormal(target: Vector3): Vector3` — Writes the normal to `target`. The normal usually has unit length. It is zero when the calculated cross product is exactly zero.
<a id="member-getarea"></a>
- `getArea(): number` — Returns the area, which is never negative.
<a id="member-getmidpoint"></a>
- `getMidpoint(target: Vector3): Vector3` — Writes the centroid, the mean of the three vertices, to `target`.
<a id="member-getplane"></a>
- `getPlane(target: Plane): Plane` — Writes the plane of the triangle, with the same normal, to `target`.
<a id="member-getbarycoord"></a>
- `getBarycoord(p: Vector3, target: Vector3): Vector3 | null` — Writes the weights of `a`, `b` and `c` for the projection of a point to `target`. Returns `null` when the determinant of the barycentric equations is 0 or less.
<a id="member-containspoint"></a>
- `containsPoint(p: Vector3): boolean` — Returns true when the projection of a point on the plane is inside the triangle or on an edge.
<a id="member-isfrontfacing"></a>
- `isFrontFacing(direction: Vector3): boolean` — Returns true when a ray along the given direction arrives at the front face.
<a id="member-getinterpolation"></a>
- `getInterpolation<T extends Vector2 | Vector3 | Vector4>(p: Vector3, a: T, b: T, c: T, target: T): T | null` — Interpolates three vertex values at a point and writes the result to `target`. Returns `null` when the determinant of the barycentric equations is 0 or less.
<a id="member-closestpointtopoint"></a>
- `closestPointToPoint(p: Vector3, target: Vector3): Vector3` — Writes the closest point of the filled triangle to `target`.
<a id="member-equals"></a>
- `equals(other: Triangle): boolean` — Returns true when all vertices are exactly equal, in the same order.

## Examples

Additional imports for these examples

```ts
import { Triangle, Vector2, Vector3, Plane } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Area and normal of a triangle.

**In[1]:=**
```ts
const triangle = new Triangle(new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(0, 4, 0));
const area = triangle.getArea();
const normal = triangle.getNormal(new Vector3()).toArray();
console.log(area, normal);
assert.equal(area, 8);
assert.deepEqual(normal, [0, 0, 1]);
```
**Out[1]=**
```text
8 [0,0,1]
```

Barycentric coordinates of a point, in the order a, b, c.

**In[2]:=**
```ts
const triangle = new Triangle(new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(0, 4, 0));
const weights = triangle.getBarycoord(new Vector3(1, 1, 0), new Vector3()).toArray();
console.log(weights);
assert.deepEqual(weights, [0.5, 0.25, 0.25]);
```
**Out[2]=**
```text
[0.5,0.25,0.25]
```

### Scope

Find the closest point of the triangle. Here it is on an edge.

**In[3]:=**
```ts
const triangle = new Triangle(new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(0, 4, 0));
const closest = triangle.closestPointToPoint(new Vector3(4, 4, 3), new Vector3()).toArray();
console.log(closest);
assert.deepEqual(closest, [2, 2, 0]);
```
**Out[3]=**
```text
[2,2,0]
```

Interpolate texture coordinates at a point.

**In[4]:=**
```ts
const triangle = new Triangle(new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(0, 4, 0));
const uv = new Vector2();
triangle.getInterpolation(new Vector3(1, 2, 0), new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1), uv);
console.log(uv.toArray());
assert.deepEqual(uv.toArray(), [0.25, 0.5]);
```
**Out[4]=**
```text
[0.25,0.5]
```

Read the vertices from an indexed list of points.

**In[5]:=**
```ts
const points = [new Vector3(0, 0, 0), new Vector3(3, 0, 0), new Vector3(3, 3, 0), new Vector3(0, 3, 0)];
const triangle = new Triangle().setFromPointsAndIndices(points, 0, 2, 3);
const midpoint = triangle.getMidpoint(new Vector3()).toArray();
console.log(midpoint);
assert.deepEqual(midpoint, [1, 2, 0]);
```
**Out[5]=**
```text
[1,2,0]
```

Interpolate an indexed attribute with the static method. The attribute needs only `getComponent(index, component)`.

**In[6]:=**
```ts
const colors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const attribute = { getComponent: (index, component) => colors[index][component] };
const weights = new Vector3(0.5, 0.25, 0.25);
const color = Triangle.getInterpolatedAttribute(attribute, 0, 1, 2, weights, new Vector3()).toArray();
console.log(color);
assert.deepEqual(color, [0.5, 0.25, 0.25]);
```
**Out[6]=**
```text
[0.5,0.25,0.25]
```

### Properties and Relations

If you exchange two vertices, the normal reverses and the front face becomes the back face.

**In[7]:=**
```ts
const triangle = new Triangle(new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(0, 4, 0));
const reversed = new Triangle(triangle.a, triangle.c, triangle.b);
const down = new Vector3(0, 0, -1);
const normals = [triangle, reversed].map((t) => t.getNormal(new Vector3()).z);
const facing = [triangle, reversed].map((t) => t.isFrontFacing(down));
console.log(normals, facing);
assert.deepEqual(normals, [1, -1]);
assert.deepEqual(facing, [true, false]);
```
**Out[7]=**
```text
[1,-1] [true,false]
```

The weighted sum of the vertices gives the point again.

**In[8]:=**
```ts
const triangle = new Triangle(new Vector3(1, 0, 2), new Vector3(4, 1, 0), new Vector3(0, 5, 1));
const p = triangle.getMidpoint(new Vector3());
const w = triangle.getBarycoord(p, new Vector3());
const sum = new Vector3().addScaled(triangle.a, w.x).addScaled(triangle.b, w.y).addScaled(triangle.c, w.z);
const same = sum.equalsApprox(p, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[8]=**
```text
true
```

### Possible Issues

`containsPoint` is true for a point far above the triangle, because it tests the projection. Test the distance from the plane also.

**In[9]:=**
```ts
const triangle = new Triangle(new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(0, 4, 0));
const p = new Vector3(1, 1, 100);
const contains = triangle.containsPoint(p);
const distance = triangle.getPlane(new Plane()).distanceToPoint(p);
console.log(contains, distance);
assert.equal(contains, true);
assert.equal(distance, 100);
```
**Out[9]=**
```text
true 100
```

A triangle without area has no barycentric coordinates. The result is `null` and the target becomes zero.

**In[10]:=**
```ts
const flat = new Triangle(new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(2, 0, 0));
const target = new Vector3(7, 7, 7);
const result = flat.getBarycoord(new Vector3(1, 0, 0), target);
console.log(result, target.toArray());
assert.equal(result, null);
assert.deepEqual(target.toArray(), [0, 0, 0]);
```
**Out[10]=**
```text
null [0,0,0]
```

With fractional coordinates, rounding can hide that the vertices are on one line. The area is almost 0, but the normal has unit length and there are barycentric coordinates.

**In[11]:=**
```ts
const p = new Vector3(0.1, 0.1, 0.3);
const flat = new Triangle(new Vector3(0, 0, 0), p, p.clone().scale(3));
const length = flat.getNormal(new Vector3()).length();
const found = flat.getBarycoord(p, new Vector3()) !== null;
const tiny = flat.getArea() < 1e-15;
console.log(tiny, length.toFixed(3), found);
assert.equal(tiny, true);
assert.ok(Math.abs(length - 1) < 1e-12);
assert.equal(found, true);
```
**Out[11]=**
```text
true 1.000 true
```

## See Also

[`Plane`](Plane.md) · [`rayTriangleParameter`](rayTriangleParameter.md) · [`boxIntersectsTriangle`](boxIntersectsTriangle.md) · [`capsuleTriangleContact`](capsuleTriangleContact.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/triangle.ts#L15`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/triangle.ts#L15)

<!-- END GENERATED -->
