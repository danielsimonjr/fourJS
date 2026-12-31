[fourJS Reference](../../index.md) / [Geometry](index.md) / Capsule

# Capsule

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/capsule.ts:9`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/capsule.ts#L9)

**Usage**

```ts
new Capsule(start = (0, 0, 0), end = (0, 1, 0), radius = 1)
```

`Capsule` is a mutable solid that contains every point within `radius` of the segment from `start` to `end`. The surface is part of the capsule.

## Import

```ts
import { Capsule } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Capsule } from 'fourJS/math';
import { Capsule } from '@fourjs/math';
```

## Details

- `start` and `end` are the centers of the two round ends. The total length is the length of the segment plus two times the radius.
- The segment is the `Line3` object `axis`. Read the ends from `axis.start` and `axis.end`.
- The constructor keeps the two vectors that you give it. `set` and `copy` copy the coordinates into the existing vectors, and `clone` makes new ones.
- When the two ends are the same point, the capsule is a sphere.
- A negative radius means an empty capsule. All its tests give false, and its bounding box is empty.
- `intersectsCapsule` and `intersectsBox` include contact at one point. `intersectsBox` measures the distance to the edges and corners of the box, not to an enlarged box.
- The class has no method that applies a matrix. Transform the ends and set the radius yourself.

### TypeScript signatures

```ts
class Capsule
new Capsule(start?: Vector3, end?: Vector3, radius?: number): Capsule
```

## Public Members

<a id="member-axis"></a>
- `readonly axis: Line3` — The central segment, from the center of one round end to the center of the other.
<a id="member-radius"></a>
- `radius: number` — The radius, in the length unit of the caller. A negative value means an empty capsule. The constructor defaults it to 1.
<a id="member-set"></a>
- `set(start: Vector3, end: Vector3, radius: number): Capsule` — Copies the two ends into the existing vectors and sets the radius.
<a id="member-copy"></a>
- `copy(other: Capsule): Capsule` — Copies the ends and the radius of another capsule.
<a id="member-clone"></a>
- `clone(): Capsule` — Returns a new capsule with new end vectors.
<a id="member-getcenter"></a>
- `getCenter(out: Vector3): Vector3` — Writes the midpoint of the segment to `out`.
<a id="member-translate"></a>
- `translate(offset: Vector3): Capsule` — Moves both ends by an offset.
<a id="member-getboundingbox"></a>
- `getBoundingBox(out: Box3): Box3` — Writes the axis-aligned box around the capsule to `out`.
<a id="member-containspoint"></a>
- `containsPoint(value: Vector3): boolean` — Returns true for a point inside the capsule or on its surface.
<a id="member-intersectscapsule"></a>
- `intersectsCapsule(other: Capsule): boolean` — Returns true when two capsules overlap or touch.
<a id="member-intersectsbox"></a>
- `intersectsBox(box: Box3): boolean` — Returns true when the capsule and an axis-aligned box overlap or touch.

## Examples

Additional imports for these examples

```ts
import { Capsule, Vector3, Box3, Sphere } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Test points against a vertical capsule. The round end goes 0.5 past the end of the segment.

**In[1]:=**
```ts
const capsule = new Capsule(new Vector3(0, 0, 0), new Vector3(0, 2, 0), 0.5);
const points = [new Vector3(0.5, 1, 0), new Vector3(0, 2.5, 0), new Vector3(0, 2.6, 0)];
const results = points.map((p) => capsule.containsPoint(p));
console.log(results);
assert.deepEqual(results, [true, true, false]);
```
**Out[1]=**
```text
[true,true,false]
```

### Scope

Get the bounding box.

**In[2]:=**
```ts
const capsule = new Capsule(new Vector3(0, 0, 0), new Vector3(0, 2, 0), 0.5);
const box = capsule.getBoundingBox(new Box3());
console.log(box.min.toArray(), box.max.toArray());
assert.deepEqual(box.min.toArray(), [-0.5, -0.5, -0.5]);
assert.deepEqual(box.max.toArray(), [0.5, 2.5, 0.5]);
```
**Out[2]=**
```text
[-0.5,-0.5,-0.5] [0.5,2.5,0.5]
```

Test two parallel capsules. Contact at a distance of exactly two radii is an intersection.

**In[3]:=**
```ts
const at = (x) => new Capsule(new Vector3(x, 0, 0), new Vector3(x, 2, 0), 0.5);
const results = [1, 1.1].map((x) => at(0).intersectsCapsule(at(x)));
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[3]=**
```text
[true,false]
```

Test a box. Near a corner of the box, the test uses the distance to the corner.

**In[4]:=**
```ts
const box = new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1));
const at = (x, y) => new Capsule(new Vector3(x, y, 0.5), new Vector3(x, y, 0.5), 1);
const results = [at(2, 0.5), at(1.75, 1.75)].map((c) => c.intersectsBox(box));
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[4]=**
```text
[true,false]
```

Move a capsule.

**In[5]:=**
```ts
const capsule = new Capsule(new Vector3(0, 0, 0), new Vector3(0, 2, 0), 0.5).translate(new Vector3(3, 0, 0));
const center = capsule.getCenter(new Vector3()).toArray();
console.log(center);
assert.deepEqual(center, [3, 1, 0]);
```
**Out[5]=**
```text
[3,1,0]
```

### Properties and Relations

The total length is the length of the segment plus two times the radius.

**In[6]:=**
```ts
const capsule = new Capsule(new Vector3(0, 0, 0), new Vector3(0, 2, 0), 0.5);
const height = capsule.getBoundingBox(new Box3()).getSize(new Vector3()).y;
const expected = capsule.axis.distance() + 2 * capsule.radius;
console.log(height, expected);
assert.equal(height, 3);
assert.equal(expected, 3);
```
**Out[6]=**
```text
3 3
```

A capsule with equal ends contains the same points as a sphere.

**In[7]:=**
```ts
const center = new Vector3(1, 1, 1);
const capsule = new Capsule(center.clone(), center.clone(), 2);
const sphere = new Sphere(center.clone(), 2);
const points = [new Vector3(3, 1, 1), new Vector3(3, 3, 1), new Vector3(0, 0, 0)];
const inside = points.map((p) => capsule.containsPoint(p));
const same = points.every((p, i) => sphere.containsPoint(p) === inside[i]);
console.log(inside, same);
assert.deepEqual(inside, [true, false, true]);
assert.equal(same, true);
```
**Out[7]=**
```text
[true,false,true] true
```

### Possible Issues

The constructor does not copy the end vectors. A later change of a vector changes the capsule.

**In[8]:=**
```ts
const end = new Vector3(0, 1, 0);
const capsule = new Capsule(new Vector3(0, 0, 0), end, 0.5);
end.y = 5;
console.log(capsule.axis.end.y);
assert.equal(capsule.axis.end.y, 5);
```
**Out[8]=**
```text
5
```

A capsule with a negative radius is empty. It does not contain its own axis.

**In[9]:=**
```ts
const capsule = new Capsule(new Vector3(0, 0, 0), new Vector3(0, 1, 0), -1);
const contains = capsule.containsPoint(new Vector3(0, 0.5, 0));
const emptyBounds = capsule.getBoundingBox(new Box3()).isEmpty();
console.log(contains, emptyBounds);
assert.equal(contains, false);
assert.equal(emptyBounds, true);
```
**Out[9]=**
```text
false true
```

## See Also

[`capsuleTriangleContact`](capsuleTriangleContact.md) · [`CapsuleTriangleContact`](CapsuleTriangleContact-class-2.md) · [`Line3`](Line3.md) · [`Sphere`](Sphere.md) · [`Box3`](Box3.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/capsule.ts#L9`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/capsule.ts#L9)

<!-- END GENERATED -->
