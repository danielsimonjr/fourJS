[fourJS Reference](../../index.md) / [Geometry](index.md) / Box3

# Box3

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/box3.ts:17`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/box3.ts#L17)

**Usage**

```ts
new Box3(min = (Infinity, Infinity, Infinity), max = (-Infinity, -Infinity, -Infinity))
```

`Box3` is a mutable 3D axis-aligned box, given by its lower corner `min` and its upper corner `max`. The faces are part of the box.

## Import

```ts
import { Box3 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Box3 } from 'fourJS/math';
import { Box3 } from '@fourjs/math';
```

## Details

- Without arguments the box is empty: `min` is positive infinity and `max` is negative infinity. The first point that you add to this default empty box sets both corners.
- A box is empty when `min` is larger than `max` on an axis. A box with zero size is not empty, and it contains its point.
- The constructor keeps the vectors that you give it. `set` and `copy` copy the coordinates into the existing vectors, and `clone` makes new ones.
- `setFromArray` reads packed x, y, z numbers and ignores an incomplete last vertex. `setFromBufferAttribute` reads the vertices through `getX`, `getY` and `getZ`.
- `applyMatrix4(m)` sets the box to the axis-aligned bounds of its eight transformed corners. For a projection it includes the division by `w`. An empty box does not change.
- For an empty box, `getCenter` and `getSize` give `(0, 0, 0)`, and `getBoundingSphere` gives a radius of -1. `intersectsSphere` is false for an empty box and for a sphere with a negative radius.
- `intersect` gives the default empty box when the two boxes have no common point.
- `toJSON` writes infinite coordinates as the strings `"Infinity"` and `"-Infinity"`, so `fromJSON` can restore an empty box from JSON text.
- A point with a `NaN` coordinate makes the matching coordinates of the box `NaN`. `isEmpty` does not detect this.
- The class has no `onChanged` hook. The hooks of the two corner vectors still run.

### TypeScript signatures

```ts
class Box3
new Box3(min?: Vector3, max?: Vector3): Box3
```

## Public Members

<a id="member-isbox3"></a>
- `readonly isBox3: true` — Always `true`. Identifies a 3D box.
<a id="member-min"></a>
- `min: Vector3` — The lower corner. The constructor keeps the vector that you give it.
<a id="member-max"></a>
- `max: Vector3` — The upper corner. The constructor keeps the vector that you give it.
<a id="member-tojson"></a>
- `toJSON(): { min: BoundCoordinate[]; max: BoundCoordinate[]; }` — Returns the corners as two arrays, with infinite coordinates as strings.
<a id="member-fromjson"></a>
- `fromJSON(data: { min: readonly BoundCoordinate[]; max: readonly BoundCoordinate[]; }): Box3` — Reads the corners from the format of `toJSON` into the existing vectors.
<a id="member-set"></a>
- `set(min: Vector3, max: Vector3): Box3` — Copies two corners into the existing vectors.
<a id="member-setfrompoints"></a>
- `setFromPoints(points: readonly Vector3[]): Box3` — Sets the box to the smallest box that contains all the points. Without points the box is empty.
<a id="member-setfrombufferattribute"></a>
- `setFromBufferAttribute(attribute: Parameters<Vector3["fromBufferAttribute"]>[0] & { readonly count: number; }): Box3` — Sets the box to the bounds of the `count` positions of an attribute.
<a id="member-getboundingsphere"></a>
- `getBoundingSphere<T extends { center: Vector3; radius: number; }>(target: T): T` — Writes the center of the box and half of its diagonal to the `center` and `radius` of `target`. An empty box gives a radius of -1.
<a id="member-setfromcenterandsize"></a>
- `setFromCenterAndSize(center: Vector3, size: Vector3): Box3` — Sets the box from its center and its full size on each axis.
<a id="member-clone"></a>
- `clone(): Box3` — Returns a new box with new corner vectors.
<a id="member-copy"></a>
- `copy(box: Box3): Box3` — Copies the corners of another box.
<a id="member-makeempty"></a>
- `makeEmpty(): Box3` — Sets the box to the default empty box.
<a id="member-isempty"></a>
- `isEmpty(): boolean` — Returns true when `min` is larger than `max` on an axis.
<a id="member-getcenter"></a>
- `getCenter(target: Vector3): Vector3` — Writes the center to `target`, or `(0, 0, 0)` for an empty box.
<a id="member-getsize"></a>
- `getSize(target: Vector3): Vector3` — Writes the size on each axis to `target`, or `(0, 0, 0)` for an empty box.
<a id="member-expandbypoint"></a>
- `expandByPoint(point: Vector3): Box3` — Grows the box to contain a point.
<a id="member-expandbyvector"></a>
- `expandByVector(margin: Vector3): Box3` — Moves both corners outward by a margin for each axis.
<a id="member-expandbyscalar"></a>
- `expandByScalar(margin: number): Box3` — Moves both corners outward by one margin. A negative margin moves them inward.
<a id="member-containspoint"></a>
- `containsPoint(point: Vector3): boolean` — Returns true for a point inside the box or on a face.
<a id="member-containsbox"></a>
- `containsBox(box: Box3): boolean` — Returns true when, on each axis, the other box does not start below `min` or end above `max`.
<a id="member-getparameter"></a>
- `getParameter(point: Vector3, target: Vector3): Vector3` — Writes the position of a point relative to the box: 0 at `min` and 1 at `max` on each axis.
<a id="member-intersectsbox"></a>
- `intersectsBox(box: Box3): boolean` — Returns true when the boxes overlap or touch.
<a id="member-clamppoint"></a>
- `clampPoint(point: Vector3, target: Vector3): Vector3` — Writes the closest point of the box to `target`.
<a id="member-distancetopoint"></a>
- `distanceToPoint(point: Vector3): number` — Returns the distance from the box to a point, which is 0 inside the box.
<a id="member-intersect"></a>
- `intersect(box: Box3): Box3` — Reduces the box to the part that it has in common with another box.
<a id="member-union"></a>
- `union(box: Box3): Box3` — Grows the box to contain another box.
<a id="member-translate"></a>
- `translate(offset: Vector3): Box3` — Moves both corners by an offset.
<a id="member-setfromarray"></a>
- `setFromArray(values: ArrayLike<number>): Box3` — Sets the box to the bounds of packed x, y, z numbers.
<a id="member-applymatrix4"></a>
- `applyMatrix4(matrix: Matrix4): Box3` — Sets the box to the bounds of its eight transformed corners.
<a id="member-intersectssphere"></a>
- `intersectsSphere(sphere: { readonly center: Vector3; readonly radius: number; }): boolean` — Returns true when the box and the sphere overlap or touch.
<a id="member-equals"></a>
- `equals(box: Box3): boolean` — Returns true when both corners are exactly equal.

## Examples

Additional imports for these examples

```ts
import { Box3, Vector3, Matrix4, Sphere } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Find the bounds of packed vertices.

**In[1]:=**
```ts
const box = new Box3().setFromArray([0, 0, 0, 2, -1, 3, 1, 4, 1]);
console.log(box.min.toArray(), box.max.toArray());
assert.deepEqual(box.min.toArray(), [0, -1, 0]);
assert.deepEqual(box.max.toArray(), [2, 4, 3]);
```
**Out[1]=**
```text
[0,-1,0] [2,4,3]
```

Center, size and a point on a face.

**In[2]:=**
```ts
const box = new Box3(new Vector3(0, 0, 0), new Vector3(2, 4, 6));
const center = box.getCenter(new Vector3()).toArray();
const size = box.getSize(new Vector3()).toArray();
const onFace = box.containsPoint(new Vector3(2, 1, 1));
console.log(center, size, onFace);
assert.deepEqual(center, [1, 2, 3]);
assert.deepEqual(size, [2, 4, 6]);
assert.equal(onFace, true);
```
**Out[2]=**
```text
[1,2,3] [2,4,6] true
```

### Scope

Transform a box. The result is the axis-aligned box around the turned box.

**In[3]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
box.applyMatrix4(new Matrix4().makeRotationZ(Math.PI / 4));
const size = box.getSize(new Vector3());
console.log(size.x.toFixed(4), size.y.toFixed(4), size.z);
assert.ok(Math.abs(size.x - 2 * Math.SQRT2) < 1e-12 && Math.abs(size.y - 2 * Math.SQRT2) < 1e-12);
assert.equal(size.z, 2);
```
**Out[3]=**
```text
2.8284 2.8284 2
```

Test a sphere, and get the sphere around the box.

**In[4]:=**
```ts
const box = new Box3(new Vector3(0, 0, 0), new Vector3(2, 4, 4));
const touches = box.intersectsSphere(new Sphere(new Vector3(5, 1, 1), 3));
const around = box.getBoundingSphere(new Sphere());
console.log(touches, around.center.toArray(), around.radius);
assert.equal(touches, true);
assert.deepEqual(around.center.toArray(), [1, 2, 2]);
assert.equal(around.radius, 3);
```
**Out[4]=**
```text
true [1,2,2] 3
```

Save an empty box as JSON text and restore it.

**In[5]:=**
```ts
const text = JSON.stringify(new Box3());
const restored = new Box3().fromJSON(JSON.parse(text));
console.log(text);
console.log(restored.isEmpty());
assert.equal(text, '{"min":["Infinity","Infinity","Infinity"],"max":["-Infinity","-Infinity","-Infinity"]}');
assert.equal(restored.isEmpty(), true);
assert.equal(restored.equals(new Box3()), true);
```
**Out[5]=**
```text
{"min":["Infinity","Infinity","Infinity"],"max":["-Infinity","-Infinity","-Infinity"]}
true
```

### Properties and Relations

A union contains both boxes, and an intersection is inside both boxes.

**In[6]:=**
```ts
const a = new Box3(new Vector3(0, 0, 0), new Vector3(4, 4, 4));
const b = new Box3(new Vector3(2, 2, 2), new Vector3(6, 6, 6));
const union = a.clone().union(b);
const common = a.clone().intersect(b);
const results = [union.containsBox(a), union.containsBox(b), a.containsBox(common), b.containsBox(common)];
console.log(results);
assert.deepEqual(results, [true, true, true, true]);
```
**Out[6]=**
```text
[true,true,true,true]
```

The distance is 0 for a point inside the box and for a point on its surface.

**In[7]:=**
```ts
const box = new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1));
const points = [new Vector3(0.5, 0.5, 0.5), new Vector3(1, 0.5, 0.5), new Vector3(4, 5, 0.5)];
const distances = points.map((p) => box.distanceToPoint(p));
console.log(distances);
assert.deepEqual(distances, [0, 0, 5]);
```
**Out[7]=**
```text
[0,0,5]
```

### Possible Issues

Repeated transforms make the box larger. Transform the original box each time, or use an `OBB`.

**In[8]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
box.applyMatrix4(new Matrix4().makeRotationZ(Math.PI / 4));
box.applyMatrix4(new Matrix4().makeRotationZ(-Math.PI / 4));
const width = box.getSize(new Vector3()).x;
console.log(width.toFixed(4));
assert.ok(Math.abs(width - 4) < 1e-12);
```
**Out[8]=**
```text
4.0000
```

A `NaN` coordinate stays in the box, and the box is not reported as empty.

**In[9]:=**
```ts
const box = new Box3().setFromPoints([new Vector3(NaN, 0, 0), new Vector3(1, 1, 1)]);
const broken = Number.isNaN(box.min.x);
console.log(broken, box.isEmpty());
assert.equal(broken, true);
assert.equal(box.isEmpty(), false);
```
**Out[9]=**
```text
true false
```

The constructor does not copy its arguments. Use `clone` for independent corners.

**In[10]:=**
```ts
const corner = new Vector3(1, 1, 1);
const box = new Box3(new Vector3(0, 0, 0), corner);
const independent = box.clone();
corner.x = 9;
console.log(box.max.x, independent.max.x);
assert.equal(box.max.x, 9);
assert.equal(independent.max.x, 1);
```
**Out[10]=**
```text
9 1
```

## See Also

[`Box2`](Box2.md) · [`OBB`](OBB.md) · [`Sphere`](Sphere.md) · [`Vector3`](../vectors/Vector3.md) · [`boxIntersectsTriangle`](boxIntersectsTriangle.md) · [`rayBoxParameter`](rayBoxParameter.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/box3.ts#L17`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/box3.ts#L17)

<!-- END GENERATED -->
