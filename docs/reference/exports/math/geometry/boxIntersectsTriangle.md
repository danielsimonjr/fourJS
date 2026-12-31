[fourJS Reference](../../index.md) / [Geometry](index.md) / boxIntersectsTriangle

# boxIntersectsTriangle

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/box-triangle.ts:36`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/box-triangle.ts#L36)

**Usage**

```ts
boxIntersectsTriangle(box, triangle)
```

`boxIntersectsTriangle(box, triangle)` returns true when a filled triangle has at least one point in common with an axis-aligned box.

## Import

```ts
import { boxIntersectsTriangle } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { boxIntersectsTriangle } from 'fourJS/math';
import { boxIntersectsTriangle } from '@fourjs/math';
```

## Details

- The box and the triangle include their boundaries, so a contact at one point gives true.
- The test uses separating axes: the three face normals of the box, the normal of the triangle, and the nine cross products of a box edge and a triangle edge.
- The vertex order does not change the geometry of the test. For a contact at the limit of floating-point precision, the result can depend on the vertex order.
- A triangle with vertices on one line acts as a segment, and a triangle with three equal vertices acts as a point.
- An empty box gives false.
- The box must have finite corners. Coordinates that are very large or very small are scaled, so the products do not overflow or underflow.
- The function does not change its arguments.

### TypeScript signatures

```ts
function boxIntersectsTriangle(box: Box3, triangle: Triangle): boolean
```

## Examples

Additional imports for these examples

```ts
import { boxIntersectsTriangle, Box3, Triangle, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Test a triangle that goes through a box.

**In[1]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const triangle = new Triangle(new Vector3(-3, 0, 0), new Vector3(3, 0, 0), new Vector3(0, 3, 0));
const hit = boxIntersectsTriangle(box, triangle);
console.log(hit);
assert.equal(hit, true);
```
**Out[1]=**
```text
true
```

### Scope

Contact at a corner of the box is an intersection. A small gap is not.

**In[2]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const triangle = new Triangle(new Vector3(1, 1, 1), new Vector3(2, 1, 1), new Vector3(1, 2, 1));
const touching = boxIntersectsTriangle(box, triangle);
const moved = new Triangle(new Vector3(1.01, 1, 1), new Vector3(2, 1, 1), new Vector3(1.01, 2, 1));
const separate = boxIntersectsTriangle(box, moved);
console.log(touching, separate);
assert.equal(touching, true);
assert.equal(separate, false);
```
**Out[2]=**
```text
true false
```

A triangle with vertices on one line acts as a segment.

**In[3]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const through = new Triangle(new Vector3(-2, 0, 0), new Vector3(3, 0, 0), new Vector3(0, 0, 0));
const beside = new Triangle(new Vector3(0, 3, 0), new Vector3(3, 0, 0), new Vector3(3, 0, 0));
const results = [through, beside].map((t) => boxIntersectsTriangle(box, t));
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[3]=**
```text
[true,false]
```

### Properties and Relations

Overlap of the bounding boxes is necessary but not sufficient. Here the triangle goes past a corner of the box.

**In[4]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const triangle = new Triangle(new Vector3(0, 3, 0), new Vector3(3, 0, 0), new Vector3(3, 3, 0));
const bounds = new Box3().setFromPoints([triangle.a, triangle.b, triangle.c]);
const boundsOverlap = box.intersectsBox(bounds);
const hit = boxIntersectsTriangle(box, triangle);
console.log(boundsOverlap, hit);
assert.equal(boundsOverlap, true);
assert.equal(hit, false);
```
**Out[4]=**
```text
true false
```

A triangle can intersect a box although none of its vertices is inside the box.

**In[5]:=**
```ts
const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const triangle = new Triangle(new Vector3(-9, -9, 0), new Vector3(9, -9, 0), new Vector3(0, 9, 0));
const inside = [triangle.a, triangle.b, triangle.c].some((p) => box.containsPoint(p));
const hit = boxIntersectsTriangle(box, triangle);
console.log(inside, hit);
assert.equal(inside, false);
assert.equal(hit, true);
```
**Out[5]=**
```text
false true
```

### Possible Issues

An empty box never intersects a triangle. A box with zero size is not empty: here it is one point, and it intersects a triangle at the same point.

**In[6]:=**
```ts
const results = [new Box3(), new Box3(new Vector3(), new Vector3())].map((box) => boxIntersectsTriangle(box, new Triangle()));
console.log(results);
assert.deepEqual(results, [false, true]);
```
**Out[6]=**
```text
[false,true]
```

## See Also

[`Box3`](Box3.md) · [`Triangle`](Triangle.md) · [`capsuleTriangleContact`](capsuleTriangleContact.md) · [`rayTriangleParameter`](rayTriangleParameter.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/box-triangle.ts#L36`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/box-triangle.ts#L36)

<!-- END GENERATED -->
