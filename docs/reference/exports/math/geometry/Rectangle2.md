[fourJS Reference](../../index.md) / [Geometry](index.md) / Rectangle2

# Rectangle2

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/rectangle2.ts:37`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/rectangle2.ts#L37)

**Usage**

```ts
new Rectangle2(x = 0, y = 0, width = 0, height = 0)
```

`Rectangle2` is a mutable axis-aligned rectangle with a corner at `x` and `y` and a size of `width` by `height`.

## Import

```ts
import { Rectangle2 } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Rectangle2 } from 'fourJS/math';
import { Rectangle2 } from '@fourjs/math';
```

## Details

- The class does not define which visual corner `x` and `y` are, or the unit. The function that takes the rectangle defines them.
- The rectangle includes its lower edges `x` and `y`, but not the edges `x + width` and `y + height`. So a point is never in two adjacent rectangles.
- A rectangle with a width or height of 0 or less is empty. It contains no point and intersects nothing.
- `intersects(r)` is false for rectangles that only share an edge. `intersection(r)` changes the receiver to the common area. Without a common area, the width or the height is 0.
- `union(r)` changes the receiver to the bounds of both rectangles and ignores an empty one.
- `expandByPoint(x, y)` grows the rectangle until the point is on an edge or inside. An empty rectangle becomes a rectangle with zero size at the point.
- The class stores all numbers without a check. Negative and fractional sizes are possible.
- `equalsApprox(r, epsilon = 1e-6)` compares the four numbers with an absolute tolerance. The class has no method for an exact comparison.
- Mutating methods call the optional `onChanged` hook once, also when the numbers do not change. A direct field write does not call it, and `copy` and `clone` do not copy it.

### TypeScript signatures

```ts
class Rectangle2
new Rectangle2(x?: number, y?: number, width?: number, height?: number): Rectangle2
```

## Public Members

<a id="member-x"></a>
- `x: number` — The position of the lower edge on the X axis. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-y"></a>
- `y: number` — The position of the lower edge on the Y axis. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-width"></a>
- `width: number` — The size along the X axis. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-height"></a>
- `height: number` — The size along the Y axis. The constructor defaults it to 0. A direct write does not call `onChanged`.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional hook that mutating methods call after they write. `copy` and `clone` do not copy it.
<a id="member-set"></a>
- `set(x: number, y: number, width: number, height: number): Rectangle2` — Sets the position and the size.
<a id="member-copy"></a>
- `copy(r: Rectangle2): Rectangle2` — Copies the position and the size of another rectangle. Its hook is not copied.
<a id="member-clone"></a>
- `clone(): Rectangle2` — Returns a new rectangle with the same numbers and no hook.
<a id="member-isempty"></a>
- `isEmpty(): boolean` — Returns true when the width or the height is 0 or less.
<a id="member-containspoint"></a>
- `containsPoint(x: number, y: number): boolean` — Returns true for a point inside the rectangle or on its `x` or `y` edge. The two opposite edges are outside.
<a id="member-equalsapprox"></a>
- `equalsApprox(r: Rectangle2, epsilon?: number): boolean` — Returns true when each number differs by at most `epsilon`, which defaults to 1e-6.
<a id="member-intersects"></a>
- `intersects(r: Rectangle2): boolean` — Returns true when the rectangles have a common area.
<a id="member-intersection"></a>
- `intersection(r: Rectangle2): Rectangle2` — Changes the rectangle to the area that it has in common with another one.
<a id="member-union"></a>
- `union(r: Rectangle2): Rectangle2` — Changes the rectangle to the bounds of itself and another one. An empty rectangle is ignored.
<a id="member-expandbypoint"></a>
- `expandByPoint(x: number, y: number): Rectangle2` — Grows the rectangle until a point is on an edge or inside. An empty rectangle becomes a rectangle with zero size at the point.

## Examples

Additional imports for these examples

```ts
import { Rectangle2, Box2, Vector2 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Test points. The lower edges are inside, and the upper edges are outside.

**In[1]:=**
```ts
const r = new Rectangle2(10, 20, 100, 50);
const results = [r.containsPoint(10, 20), r.containsPoint(109.9, 69.9), r.containsPoint(110, 70)];
console.log(results);
assert.deepEqual(results, [true, true, false]);
```
**Out[1]=**
```text
[true,true,false]
```

Find the common area of two rectangles.

**In[2]:=**
```ts
const r = new Rectangle2(0, 0, 4, 4).intersection(new Rectangle2(2, 1, 4, 4));
console.log(r.x, r.y, r.width, r.height);
assert.deepEqual([r.x, r.y, r.width, r.height], [2, 1, 2, 3]);
```
**Out[2]=**
```text
2 1 2 3
```

### Scope

Find the bounds of two rectangles.

**In[3]:=**
```ts
const r = new Rectangle2(0, 0, 1, 1).union(new Rectangle2(3, 4, 1, 1));
console.log(r.x, r.y, r.width, r.height);
assert.deepEqual([r.x, r.y, r.width, r.height], [0, 0, 4, 5]);
```
**Out[3]=**
```text
0 0 4 5
```

Grow a rectangle to a point outside it.

**In[4]:=**
```ts
const r = new Rectangle2(0, 0, 2, 2).expandByPoint(5, -3);
console.log(r.x, r.y, r.width, r.height);
assert.deepEqual([r.x, r.y, r.width, r.height], [0, -3, 5, 5]);
```
**Out[4]=**
```text
0 -3 5 5
```

### Properties and Relations

A point on the common edge of two adjacent rectangles is in only one of them.

**In[5]:=**
```ts
const left = new Rectangle2(0, 0, 4, 4);
const right = new Rectangle2(4, 0, 4, 4);
const results = [left.containsPoint(4, 1), right.containsPoint(4, 1), left.intersects(right)];
console.log(results);
assert.deepEqual(results, [false, true, false]);
```
**Out[5]=**
```text
[false,true,false]
```

A `Box2` with the same corners includes all its edges.

**In[6]:=**
```ts
const rectangle = new Rectangle2(0, 0, 4, 4).containsPoint(4, 4);
const box = new Box2(new Vector2(0, 0), new Vector2(4, 4)).containsPoint(new Vector2(4, 4));
console.log(rectangle, box);
assert.equal(rectangle, false);
assert.equal(box, true);
```
**Out[6]=**
```text
false true
```

The hook runs for each mutating method, but not for a direct field write.

**In[7]:=**
```ts
const r = new Rectangle2(0, 0, 2, 2);
let calls = 0;
r.onChanged = () => {
  calls += 1;
};
r.set(0, 0, 4, 4);
r.union(new Rectangle2());
r.width = 8;
console.log(calls);
assert.equal(calls, 2);
```
**Out[7]=**
```text
2
```

### Possible Issues

`expandByPoint` puts the point on an upper edge, which is outside the rectangle. For a region of pixels, add one pixel to the size.

**In[8]:=**
```ts
const r = new Rectangle2(0, 0, 2, 2).expandByPoint(5, 5);
const before = r.containsPoint(5, 5);
const larger = new Rectangle2(r.x, r.y, r.width + 1, r.height + 1).containsPoint(5, 5);
console.log(before, larger);
assert.equal(before, false);
assert.equal(larger, true);
```
**Out[8]=**
```text
false true
```

You cannot collect points from an empty rectangle. It has zero size after each point, so the next point replaces the previous one. Use `Box2.setFromPoints`.

**In[9]:=**
```ts
const r = new Rectangle2().expandByPoint(0, 0).expandByPoint(5, 5);
const box = new Box2().setFromPoints([new Vector2(0, 0), new Vector2(5, 5)]);
const size = box.getSize(new Vector2()).toArray();
console.log(r.x, r.y, r.width, r.height, size);
assert.deepEqual([r.x, r.y, r.width, r.height], [5, 5, 0, 0]);
assert.deepEqual(size, [5, 5]);
```
**Out[9]=**
```text
5 5 0 0 [5,5]
```

A negative size makes the rectangle empty. The class does not exchange the edges.

**In[10]:=**
```ts
const r = new Rectangle2(4, 4, -4, -4);
const results = [r.isEmpty(), r.containsPoint(2, 2)];
console.log(results);
assert.deepEqual(results, [true, false]);
```
**Out[10]=**
```text
[true,false]
```

## See Also

[`Box2`](Box2.md) · [`Vector2`](../vectors/Vector2.md) · [`Vector4`](../vectors/Vector4.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/rectangle2.ts#L37`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/rectangle2.ts#L37)

<!-- END GENERATED -->
