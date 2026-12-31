[fourJS Reference](../../index.md) / [Geometry](index.md) / Sphere

# Sphere

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/sphere.ts:10`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/sphere.ts#L10)

**Usage**

```ts
new Sphere(center = new Vector3(), radius = -1)
```

`Sphere` is a mutable sphere with a `center` and a `radius`. The surface is part of the sphere, and a negative radius means an empty sphere.

## Import

```ts
import { Sphere } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Sphere } from 'fourJS/math';
import { Sphere } from '@fourjs/math';
```

## Details

- The default radius is -1, so a new sphere is empty until you set a radius. A sphere with a radius of 0 is not empty; it contains its center.
- The constructor keeps the center vector that you give it. `set`, `copy` and `fromJSON` copy the coordinates into the existing vector.
- `distanceToPoint(p)` is the signed distance to the surface. It is negative inside the sphere, and `Infinity` for an empty sphere.
- `setFromPoints(points, center?)` uses the center of the bounding box of the points, or the given center, and the largest distance from it. The result contains all the points but is not always the smallest sphere. Without points the sphere is empty.
- `union(other)` gives the smallest sphere that contains both spheres. An empty sphere has no effect on the other one.
- `applyMatrix4(m)` is for an affine matrix. It multiplies the radius by a factor that is large enough to contain the transformed sphere. For a scale along the axes that a rotation follows, the factor is the largest scale. For a shear the result can be larger than necessary.
- `clampPoint(p, target)` writes the closest point of the solid sphere: `p` itself when it is inside, or a point on the surface. An empty sphere gives `p`.
- `intersectsSphere` and `intersectsBox` include contact at one point, and are false for an empty sphere.

### TypeScript signatures

```ts
class Sphere
new Sphere(center?: Vector3, radius?: number): Sphere
```

## Public Members

<a id="member-issphere"></a>
- `readonly isSphere: true` — Always `true`. Identifies a sphere.
<a id="member-center"></a>
- `center: Vector3` — The center. The constructor keeps the vector that you give it.
<a id="member-radius"></a>
- `radius: number` — The radius, in the length unit of the caller. A negative value means an empty sphere. The constructor defaults it to -1.
<a id="member-tojson"></a>
- `toJSON(): { center: number[]; radius: number; }` — Returns the center as an array and the radius.
<a id="member-fromjson"></a>
- `fromJSON(data: { center: ArrayLike<number>; radius: number; }): Sphere` — Reads the format of `toJSON` into the existing center vector.
<a id="member-set"></a>
- `set(center: Vector3, radius: number): Sphere` — Copies a center into the existing vector and sets the radius.
<a id="member-copy"></a>
- `copy(other: Sphere): Sphere` — Copies the center and the radius of another sphere.
<a id="member-clone"></a>
- `clone(): Sphere` — Returns a new sphere with a new center vector.
<a id="member-makeempty"></a>
- `makeEmpty(): Sphere` — Sets the center to the origin and the radius to -1.
<a id="member-isempty"></a>
- `isEmpty(): boolean` — Returns true when the radius is negative.
<a id="member-setfrompoints"></a>
- `setFromPoints(points: readonly Vector3[], center?: Vector3): Sphere` — Sets the sphere to contain all the points, about the center of their bounding box or about a given center.
<a id="member-containspoint"></a>
- `containsPoint(point: Vector3): boolean` — Returns true for a point inside the sphere or on its surface.
<a id="member-distancetopoint"></a>
- `distanceToPoint(point: Vector3): number` — Returns the signed distance from the surface to a point, negative inside.
<a id="member-intersectssphere"></a>
- `intersectsSphere(other: Sphere): boolean` — Returns true when two spheres overlap or touch.
<a id="member-intersectsbox"></a>
- `intersectsBox(box: Box3): boolean` — Returns true when the sphere and an axis-aligned box overlap or touch.
<a id="member-clamppoint"></a>
- `clampPoint(point: Vector3, target: Vector3): Vector3` — Writes the closest point of the solid sphere to `target`.
<a id="member-getboundingbox"></a>
- `getBoundingBox(target: Box3): Box3` — Writes the axis-aligned box around the sphere to `target`. An empty sphere gives an empty box.
<a id="member-translate"></a>
- `translate(offset: Vector3): Sphere` — Moves the center by an offset.
<a id="member-applymatrix4"></a>
- `applyMatrix4(matrix: Matrix4): Sphere` — Transforms the center and increases or decreases the radius so that the sphere contains the transformed volume.
<a id="member-expandbypoint"></a>
- `expandByPoint(point: Vector3): Sphere` — Grows the sphere to contain a point, and moves the center toward that point. An empty sphere becomes that point.
<a id="member-union"></a>
- `union(other: Sphere): Sphere` — Sets the sphere to the smallest sphere that contains both spheres.
<a id="member-equals"></a>
- `equals(other: Sphere): boolean` — Returns true when the center and the radius are exactly equal.

## Examples

Additional imports for these examples

```ts
import { Sphere, Vector3, Box3, Matrix4 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Test a point on the surface, and measure signed distances.

**In[1]:=**
```ts
const sphere = new Sphere(new Vector3(0, 0, 0), 2);
const onSurface = sphere.containsPoint(new Vector3(0, 2, 0));
const outside = sphere.distanceToPoint(new Vector3(0, 5, 0));
const inside = sphere.distanceToPoint(new Vector3(0, 0, 0));
console.log(onSurface, outside, inside);
assert.equal(onSurface, true);
assert.equal(outside, 3);
assert.equal(inside, -2);
```
**Out[1]=**
```text
true 3 -2
```

Find a sphere around a set of points.

**In[2]:=**
```ts
const sphere = new Sphere().setFromPoints([new Vector3(-1, 0, 0), new Vector3(3, 0, 0), new Vector3(1, 1, 0)]);
console.log(sphere.center.x, sphere.radius.toFixed(4));
assert.equal(sphere.center.x, 1);
assert.ok(Math.abs(sphere.radius - Math.sqrt(4.25)) < 1e-12);
```
**Out[2]=**
```text
1 2.0616
```

### Scope

Transform a sphere. The radius takes the largest scale.

**In[3]:=**
```ts
const m = new Matrix4().makeTranslation(10, 0, 0).scale(new Vector3(2, 3, 1));
const sphere = new Sphere(new Vector3(1, 0, 0), 1).applyMatrix4(m);
console.log(sphere.center.toArray(), sphere.radius);
assert.deepEqual(sphere.center.toArray(), [12, 0, 0]);
assert.equal(sphere.radius, 3);
```
**Out[3]=**
```text
[12,0,0] 3
```

Combine two spheres, and grow a sphere to contain a point.

**In[4]:=**
```ts
const both = new Sphere(new Vector3(0, 0, 0), 1).union(new Sphere(new Vector3(4, 0, 0), 1));
const grown = new Sphere(new Vector3(0, 0, 0), 1).expandByPoint(new Vector3(3, 0, 0));
console.log(both.center.x, both.radius, grown.center.x, grown.radius);
assert.ok(Math.abs(both.center.x - 2) < 1e-12);
assert.equal(both.radius, 3);
assert.ok(Math.abs(grown.center.x - 1) < 1e-12);
assert.equal(grown.radius, 2);
```
**Out[4]=**
```text
2 3 1 2
```

Convert to JSON data and back.

**In[5]:=**
```ts
const text = JSON.stringify(new Sphere(new Vector3(1, 2, 3), 4));
const restored = new Sphere().fromJSON(JSON.parse(text));
console.log(text, restored.radius);
assert.equal(text, '{"center":[1,2,3],"radius":4}');
assert.equal(restored.radius, 4);
```
**Out[5]=**
```text
{"center":[1,2,3],"radius":4} 4
```

### Properties and Relations

The closest point of the sphere is at the distance that `distanceToPoint` gives.

**In[6]:=**
```ts
const sphere = new Sphere(new Vector3(0, 0, 1), 2);
const p = new Vector3(0, 0, 8);
const closest = sphere.clampPoint(p, new Vector3());
const distances = [closest.distanceTo(p), sphere.distanceToPoint(p)];
console.log(closest.toArray(), distances);
assert.deepEqual(closest.toArray(), [0, 0, 3]);
assert.deepEqual(distances, [5, 5]);
```
**Out[6]=**
```text
[0,0,3] [5,5]
```

The bounding box of a sphere has edges of twice the radius.

**In[7]:=**
```ts
const box = new Sphere(new Vector3(1, 2, 3), 2).getBoundingBox(new Box3());
console.log(box.min.toArray(), box.max.toArray());
assert.deepEqual(box.min.toArray(), [-1, 0, 1]);
assert.deepEqual(box.max.toArray(), [3, 4, 5]);
```
**Out[7]=**
```text
[-1,0,1] [3,4,5]
```

### Possible Issues

A sphere without a radius is empty, also when you give a center.

**In[8]:=**
```ts
const sphere = new Sphere(new Vector3(1, 2, 3));
const contains = sphere.containsPoint(new Vector3(1, 2, 3));
console.log(sphere.radius, sphere.isEmpty(), contains);
assert.equal(sphere.radius, -1);
assert.equal(sphere.isEmpty(), true);
assert.equal(contains, false);
```
**Out[8]=**
```text
-1 true false
```

`setFromPoints` does not always give the smallest sphere. A better center gives a smaller radius.

**In[9]:=**
```ts
const points = [new Vector3(0, 0, 0), new Vector3(2, 0, 0), new Vector3(1, 2, 0)];
const automatic = new Sphere().setFromPoints(points).radius;
const selected = new Sphere().setFromPoints(points, new Vector3(1, 0.75, 0)).radius;
console.log(automatic.toFixed(4), selected);
assert.ok(Math.abs(automatic - Math.SQRT2) < 1e-12);
assert.equal(selected, 1.25);
```
**Out[9]=**
```text
1.4142 1.25
```

After a shear the sphere can be larger than necessary. This shear stretches a unit sphere to 1.6180, but the new radius is the square root of 3.

**In[10]:=**
```ts
const shear = new Matrix4(1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
const radius = new Sphere(new Vector3(), 1).applyMatrix4(shear).radius;
const stretch = (1 + Math.sqrt(5)) / 2;
console.log(radius.toFixed(4), stretch.toFixed(4));
assert.ok(Math.abs(radius - Math.sqrt(3)) < 1e-12);
assert.ok(radius > stretch);
assert.equal(stretch.toFixed(4), '1.6180');
```
**Out[10]=**
```text
1.7321 1.6180
```

## See Also

[`Box3`](Box3.md) · [`Capsule`](Capsule.md) · [`Vector3`](../vectors/Vector3.md) · [`Ray`](Ray.md) · [`Plane`](Plane.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/sphere.ts#L10`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/sphere.ts#L10)

<!-- END GENERATED -->
