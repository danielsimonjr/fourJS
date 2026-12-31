[fourJS Reference](../../index.md) / [Geometry](index.md) / Box2

# Box2

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/box2.ts:5`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/box2.ts#L5)

**Usage**

```ts
new Box2(min = (Infinity, Infinity), max = (-Infinity, -Infinity))
```

`Box2` is a mutable 2D axis-aligned box, given by its lower corner `min` and its upper corner `max`. The edges are part of the box.

## Import

```ts
import { Box2 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Box2 } from 'fourJS/math';
import { Box2 } from '@fourjs/math';
```

## Details

- Without arguments the box is empty: `min` is positive infinity and `max` is negative infinity. The first point that you add to this default empty box sets both corners.
- A box is empty when `min` is larger than `max` on an axis. A box with zero size is not empty, and it contains its point. Call `makeEmpty` before you collect points in a box that is empty for another reason, such as a negative margin.
- The constructor keeps the vectors that you give it. `set` and `copy` copy the coordinates into the existing vectors, and `clone` makes new ones.
- Methods that change the box return the receiver. `getCenter`, `getSize`, `getParameter` and `clampPoint` write into a target vector and return that vector.
- For an empty box, `getCenter` and `getSize` give `(0, 0)`. `distanceToPoint` gives `Infinity` for the default empty box.
- `intersect` gives the default empty box when the two boxes have no common point. Boxes that only touch have an intersection with zero width or height, which is not empty.
- `getParameter` gives `(0, 0)` at `min` and `(1, 1)` at `max`. It divides by the size, so an axis with zero size gives a value that is not finite.
- The class has no `onChanged` hook. The hooks of the two corner vectors still run, because the methods change these vectors through `Vector2` methods.

### TypeScript signatures

```ts
class Box2
new Box2(min?: Vector2, max?: Vector2): Box2
```

## Public Members

<a id="member-isbox2"></a>
- `readonly isBox2: true` — Always `true`. Identifies a 2D box.
<a id="member-min"></a>
- `min: Vector2` — The lower corner. The constructor keeps the vector that you give it.
<a id="member-max"></a>
- `max: Vector2` — The upper corner. The constructor keeps the vector that you give it.
<a id="member-set"></a>
- `set(min: Vector2, max: Vector2): Box2` — Copies two corners into the existing vectors.
<a id="member-setfrompoints"></a>
- `setFromPoints(points: readonly Vector2[]): Box2` — Sets the box to the smallest box that contains all the points. Without points the box is empty.
<a id="member-setfromcenterandsize"></a>
- `setFromCenterAndSize(center: Vector2, size: Vector2): Box2` — Sets the box from its center and its full width and height.
<a id="member-clone"></a>
- `clone(): Box2` — Returns a new box with new corner vectors.
<a id="member-copy"></a>
- `copy(box: Box2): Box2` — Copies the corners of another box.
<a id="member-makeempty"></a>
- `makeEmpty(): Box2` — Sets the box to the default empty box.
<a id="member-isempty"></a>
- `isEmpty(): boolean` — Returns true when `min` is larger than `max` on an axis.
<a id="member-getcenter"></a>
- `getCenter(target: Vector2): Vector2` — Writes the center to `target`, or `(0, 0)` for an empty box.
<a id="member-getsize"></a>
- `getSize(target: Vector2): Vector2` — Writes the width and height to `target`, or `(0, 0)` for an empty box.
<a id="member-expandbypoint"></a>
- `expandByPoint(point: Vector2): Box2` — Grows the box to contain a point.
<a id="member-expandbyvector"></a>
- `expandByVector(margin: Vector2): Box2` — Moves both corners outward by a margin for each axis.
<a id="member-expandbyscalar"></a>
- `expandByScalar(margin: number): Box2` — Moves both corners outward by one margin. A negative margin moves them inward.
<a id="member-containspoint"></a>
- `containsPoint(point: Vector2): boolean` — Returns true for a point inside the box or on an edge.
<a id="member-containsbox"></a>
- `containsBox(box: Box2): boolean` — Returns true when, on each axis, the other box does not start below `min` or end above `max`.
<a id="member-getparameter"></a>
- `getParameter(point: Vector2, target: Vector2): Vector2` — Writes the position of a point relative to the box: 0 at `min` and 1 at `max` on each axis.
<a id="member-intersectsbox"></a>
- `intersectsBox(box: Box2): boolean` — Returns true when the boxes overlap or touch.
<a id="member-clamppoint"></a>
- `clampPoint(point: Vector2, target: Vector2): Vector2` — Writes the closest point of the box to `target`.
<a id="member-distancetopoint"></a>
- `distanceToPoint(point: Vector2): number` — Returns the distance from the box to a point, which is 0 inside the box.
<a id="member-intersect"></a>
- `intersect(box: Box2): Box2` — Reduces the box to the part that it has in common with another box.
<a id="member-union"></a>
- `union(box: Box2): Box2` — Grows the box to contain another box.
<a id="member-translate"></a>
- `translate(offset: Vector2): Box2` — Moves both corners by an offset.
<a id="member-equals"></a>
- `equals(box: Box2): boolean` — Returns true when both corners are exactly equal.

## Examples

Additional imports for these examples

```ts
import { Box2, Vector2, Rectangle2 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Find the bounds of a set of points.

**In[1]:=**
```ts
const box = new Box2().setFromPoints([new Vector2(1, 5), new Vector2(4, 2), new Vector2(-1, 3)]);
console.log(box.min.toArray(), box.max.toArray());
assert.deepEqual(box.min.toArray(), [-1, 2]);
assert.deepEqual(box.max.toArray(), [4, 5]);
```
**Out[1]=**
```text
[-1,2] [4,5]
```

Test points against a box. A point on an edge is inside.

**In[2]:=**
```ts
const box = new Box2().setFromCenterAndSize(new Vector2(0, 0), new Vector2(4, 2));
const corner = box.containsPoint(new Vector2(2, 1));
const outside = box.containsPoint(new Vector2(2.1, 0));
console.log(corner, outside);
assert.equal(corner, true);
assert.equal(outside, false);
```
**Out[2]=**
```text
true false
```

### Scope

Find the closest point of the box and the distance to it.

**In[3]:=**
```ts
const box = new Box2(new Vector2(0, 0), new Vector2(2, 2));
const p = new Vector2(5, 6);
const closest = box.clampPoint(p, new Vector2()).toArray();
const distance = box.distanceToPoint(p);
console.log(closest, distance);
assert.deepEqual(closest, [2, 2]);
assert.equal(distance, 5);
```
**Out[3]=**
```text
[2,2] 5
```

Combine two boxes.

**In[4]:=**
```ts
const a = new Box2(new Vector2(0, 0), new Vector2(4, 4));
const b = new Box2(new Vector2(2, 1), new Vector2(6, 3));
const common = a.clone().intersect(b);
const both = a.clone().union(b);
console.log([...common.min, ...common.max], [...both.min, ...both.max]);
assert.deepEqual([...common.min, ...common.max], [2, 1, 4, 3]);
assert.deepEqual([...both.min, ...both.max], [0, 0, 6, 4]);
```
**Out[4]=**
```text
[2,1,4,3] [0,0,6,4]
```

Convert a position to a fraction of the box size.

**In[5]:=**
```ts
const box = new Box2(new Vector2(10, 20), new Vector2(30, 60));
const fraction = box.getParameter(new Vector2(15, 60), new Vector2()).toArray();
console.log(fraction);
assert.deepEqual(fraction, [0.25, 1]);
```
**Out[5]=**
```text
[0.25,1]
```

### Properties and Relations

`getCenter` and `getSize` are the inverse of `setFromCenterAndSize`.

**In[6]:=**
```ts
const box = new Box2().setFromCenterAndSize(new Vector2(1, 2), new Vector2(6, 4));
const center = box.getCenter(new Vector2()).toArray();
const size = box.getSize(new Vector2()).toArray();
console.log(center, size);
assert.deepEqual(center, [1, 2]);
assert.deepEqual(size, [6, 4]);
```
**Out[6]=**
```text
[1,2] [6,4]
```

The upper edge belongs to a `Box2`, but not to a `Rectangle2` with the same size.

**In[7]:=**
```ts
const inBox = new Box2(new Vector2(0, 0), new Vector2(4, 4)).containsPoint(new Vector2(4, 4));
const inRectangle = new Rectangle2(0, 0, 4, 4).containsPoint(4, 4);
console.log(inBox, inRectangle);
assert.equal(inBox, true);
assert.equal(inRectangle, false);
```
**Out[7]=**
```text
true false
```

### Possible Issues

The constructor does not copy its arguments. A later change of the vector changes the box.

**In[8]:=**
```ts
const corner = new Vector2(1, 1);
const box = new Box2(new Vector2(0, 0), corner);
corner.x = 9;
console.log(box.max.x);
assert.equal(box.max.x, 9);
```
**Out[8]=**
```text
9
```

A negative margin can make a box empty. `getSize` then gives zero, not a negative size.

**In[9]:=**
```ts
const box = new Box2(new Vector2(0, 0), new Vector2(1, 1)).expandByScalar(-1);
const size = box.getSize(new Vector2()).toArray();
console.log(box.isEmpty(), size);
assert.equal(box.isEmpty(), true);
assert.deepEqual(size, [0, 0]);
```
**Out[9]=**
```text
true [0,0]
```

Every box contains the default empty box, and a box with finite corners does not intersect it.

**In[10]:=**
```ts
const box = new Box2(new Vector2(0, 0), new Vector2(1, 1));
const empty = new Box2();
const contains = box.containsBox(empty);
const intersects = box.intersectsBox(empty);
console.log(contains, intersects);
assert.equal(contains, true);
assert.equal(intersects, false);
```
**Out[10]=**
```text
true false
```

## See Also

[`Box3`](Box3.md) · [`Rectangle2`](Rectangle2.md) · [`Vector2`](../vectors/Vector2.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/box2.ts#L5`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/box2.ts#L5)

<!-- END GENERATED -->
