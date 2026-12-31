[fourJS Reference](../../index.md) / [Geometry](index.md) / Line3

# Line3

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/line3.ts:11`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/line3.ts#L11)

**Usage**

```ts
new Line3(start = new Vector3(), end = new Vector3())
```

`Line3` is a mutable 3D line segment from `start` to `end`.

## Import

```ts
import { Line3 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Line3 } from 'fourJS/math';
import { Line3 } from '@fourjs/math';
```

## Details

- The constructor keeps the vectors that you give it. `set` and `copy` copy the coordinates into the existing vectors, and `clone` makes new ones.
- A point on the line is `start + t * (end - start)`. `t` is 0 at `start` and 1 at `end`. `at(t, target)` does not limit `t`, so a value outside 0 to 1 gives a point outside the segment.
- `getCenter`, `delta`, `at` and `closestPointToPoint` write into a target vector and return it.
- `closestPointToPointParameter(p, clampToLine)` and `closestPointToPoint(p, clampToLine, target)` stay on the segment only when `clampToLine` is true. A segment with zero length gives the parameter 0.
- `distanceSqToLine3(line, closestHere?, closestThere?)` returns the squared distance between two finite segments, and writes the closest points to the optional vectors. A segment with a length of 1e-8 or less acts as a point.
- `applyMatrix4(m)` transforms both ends as points and divides by `w`.
- `equals` compares the ends in order. A segment is not equal to the same segment with its ends exchanged.

### TypeScript signatures

```ts
class Line3
new Line3(start?: Vector3, end?: Vector3): Line3
```

## Public Members

<a id="member-start"></a>
- `start: Vector3` — The start point. The constructor keeps the vector that you give it.
<a id="member-end"></a>
- `end: Vector3` — The end point. The constructor keeps the vector that you give it.
<a id="member-set"></a>
- `set(start: Vector3, end: Vector3): Line3` — Copies two points into the existing vectors.
<a id="member-copy"></a>
- `copy(line: Line3): Line3` — Copies the ends of another segment.
<a id="member-clone"></a>
- `clone(): Line3` — Returns a new segment with new end vectors.
<a id="member-equals"></a>
- `equals(line: Line3): boolean` — Returns true when both ends are exactly equal, in the same order.
<a id="member-getcenter"></a>
- `getCenter(target: Vector3): Vector3` — Writes the midpoint to `target`.
<a id="member-delta"></a>
- `delta(target: Vector3): Vector3` — Writes the vector `end - start` to `target`.
<a id="member-distancesq"></a>
- `distanceSq(): number` — Returns the squared length of the segment.
<a id="member-distance"></a>
- `distance(): number` — Returns the length of the segment.
<a id="member-at"></a>
- `at(t: number, target: Vector3): Vector3` — Writes the point at the parameter `t` to `target`. The parameter is not limited.
<a id="member-closestpointtopointparameter"></a>
- `closestPointToPointParameter(point: Vector3, clampToLine: boolean): number` — Returns the parameter of the closest point to a given point. It is limited to 0 to 1 only when `clampToLine` is true.
<a id="member-closestpointtopoint"></a>
- `closestPointToPoint(point: Vector3, clampToLine: boolean, target: Vector3): Vector3` — Writes the closest point to a given point to `target`. It stays on the segment only when `clampToLine` is true.
<a id="member-distancesqtoline3"></a>
- `distanceSqToLine3(line: Line3, closestHere?: Vector3, closestThere?: Vector3): number` — Returns the squared distance to another finite segment, and writes the two closest points to the optional vectors.
<a id="member-applymatrix4"></a>
- `applyMatrix4(matrix: Matrix4): Line3` — Transforms both ends by a matrix, with division by `w`.

## Examples

Additional imports for these examples

```ts
import { Line3, Vector3, Matrix4 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Length and midpoint of a segment.

**In[1]:=**
```ts
const line = new Line3(new Vector3(0, 0, 0), new Vector3(3, 4, 0));
const length = line.distance();
const center = line.getCenter(new Vector3()).toArray();
console.log(length, center);
assert.equal(length, 5);
assert.deepEqual(center, [1.5, 2, 0]);
```
**Out[1]=**
```text
5 [1.5,2,0]
```

Points at a parameter. A parameter of 2 is outside the segment.

**In[2]:=**
```ts
const line = new Line3(new Vector3(0, 0, 0), new Vector3(3, 4, 0));
const quarter = line.at(0.25, new Vector3()).toArray();
const beyond = line.at(2, new Vector3()).toArray();
console.log(quarter, beyond);
assert.deepEqual(quarter, [0.75, 1, 0]);
assert.deepEqual(beyond, [6, 8, 0]);
```
**Out[2]=**
```text
[0.75,1,0] [6,8,0]
```

### Scope

Find the closest point, with and without the limit to the segment.

**In[3]:=**
```ts
const line = new Line3(new Vector3(0, 0, 0), new Vector3(10, 0, 0));
const p = new Vector3(15, 3, 0);
const onSegment = line.closestPointToPoint(p, true, new Vector3()).toArray();
const onLine = line.closestPointToPoint(p, false, new Vector3()).toArray();
console.log(onSegment, onLine);
assert.deepEqual(onSegment, [10, 0, 0]);
assert.deepEqual(onLine, [15, 0, 0]);
```
**Out[3]=**
```text
[10,0,0] [15,0,0]
```

Find the closest points of two segments that do not meet.

**In[4]:=**
```ts
const a = new Line3(new Vector3(0, 0, 0), new Vector3(10, 0, 0));
const b = new Line3(new Vector3(5, -5, 3), new Vector3(5, 5, 3));
const [onA, onB] = [new Vector3(), new Vector3()];
const squared = a.distanceSqToLine3(b, onA, onB);
console.log(squared, onA.toArray(), onB.toArray());
assert.equal(squared, 9);
assert.deepEqual(onA.toArray(), [5, 0, 0]);
assert.deepEqual(onB.toArray(), [5, 0, 3]);
```
**Out[4]=**
```text
9 [5,0,0] [5,0,3]
```

Transform both ends with a matrix.

**In[5]:=**
```ts
const line = new Line3(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
line.applyMatrix4(new Matrix4().makeTranslation(0, 5, 0));
console.log(line.start.toArray(), line.end.toArray());
assert.deepEqual(line.start.toArray(), [0, 5, 0]);
assert.deepEqual(line.end.toArray(), [1, 5, 0]);
```
**Out[5]=**
```text
[0,5,0] [1,5,0]
```

### Properties and Relations

`at` with the closest parameter gives the closest point. The vector to the point is then perpendicular to the segment.

**In[6]:=**
```ts
const line = new Line3(new Vector3(0, 0, 0), new Vector3(4, 0, 0));
const p = new Vector3(1, 7, 0);
const t = line.closestPointToPointParameter(p, true);
const closest = line.at(t, new Vector3());
const product = p.clone().sub(closest).dot(line.delta(new Vector3()));
console.log(t, closest.toArray(), product);
assert.equal(t, 0.25);
assert.deepEqual(closest.toArray(), [1, 0, 0]);
assert.equal(product, 0);
```
**Out[6]=**
```text
0.25 [1,0,0] 0
```

### Possible Issues

Without a value for `clampToLine`, the closest point can be outside the segment.

**In[7]:=**
```ts
const line = new Line3(new Vector3(0, 0, 0), new Vector3(10, 0, 0));
const t = line.closestPointToPointParameter(new Vector3(15, 3, 0));
console.log(t);
assert.equal(t, 1.5);
```
**Out[7]=**
```text
1.5
```

`distanceSqToLine3` returns the squared distance.

**In[8]:=**
```ts
const a = new Line3(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const b = new Line3(new Vector3(0, 4, 0), new Vector3(1, 4, 0));
const squared = a.distanceSqToLine3(b);
const distance = Math.sqrt(squared);
console.log(squared, distance);
assert.equal(squared, 16);
assert.equal(distance, 4);
```
**Out[8]=**
```text
16 4
```

The order of the ends is important for `equals`.

**In[9]:=**
```ts
const a = new Line3(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const b = new Line3(new Vector3(1, 0, 0), new Vector3(0, 0, 0));
const same = a.equals(b);
console.log(same);
assert.equal(same, false);
```
**Out[9]=**
```text
false
```

## See Also

[`Ray`](Ray.md) · [`Plane`](Plane.md) · [`Capsule`](Capsule.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/line3.ts#L11`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/line3.ts#L11)

<!-- END GENERATED -->
