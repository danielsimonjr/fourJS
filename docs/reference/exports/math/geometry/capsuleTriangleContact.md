[fourJS Reference](../../index.md) / [Geometry](index.md) / capsuleTriangleContact

# capsuleTriangleContact

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/capsule-triangle.ts:42`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/capsule-triangle.ts#L42)

**Usage**

```ts
capsuleTriangleContact(capsule, triangle, out)
```

`capsuleTriangleContact(capsule, triangle, out)` finds the contact between a capsule and a filled triangle. It writes the contact to `out` and returns `out`, or returns `null` when they do not touch.

## Import

```ts
import { capsuleTriangleContact } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { capsuleTriangleContact } from 'fourJS/math';
import { capsuleTriangleContact } from '@fourjs/math';
```

## Details

- The contact is a pair of closest points: `pointOnAxis` on the central segment of the capsule, and `pointOnTriangle` on the triangle.
- `normal` points from `pointOnTriangle` to `pointOnAxis`. It usually has unit length. When a squared length underflows, `normal` can have the wrong length or direction. `depth` is the radius minus the distance between the two points, in the length unit of the caller. It is 0 when the surfaces only touch.
- The triangle has two sides. The winding does not change `depth`, except for rounding error. When the two points are the same and neither side of the triangle holds a longer part of the segment, the winding sets the direction of `normal`. When more than one pair of points is closest, the vertex order can select the pair. At the limit of floating-point precision, the vertex order can also change `normal` and can decide if there is a contact.
- When the segment goes through the triangle, the two points are the same and `depth` is the full radius. The normal is then the face normal, turned to the side on which the longer part of the segment lies.
- When the two points are the same and the calculated cross product of the triangle is exactly zero, `normal` is zero. For a triangle without area, rounding can give a cross product that is not zero, and then `normal` can have unit length in a direction that rounding sets.
- A capsule with equal ends acts as a sphere, and a triangle without area usually acts as a segment or a point, but with fractional coordinates rounding can give a wrong closest point.
- A capsule with a negative radius gives `null`. When the result is `null`, `out` does not change.
- The function does not change the capsule or the triangle.

### TypeScript signatures

```ts
function capsuleTriangleContact(capsule: Capsule, triangle: Triangle, out: CapsuleTriangleContact): CapsuleTriangleContact | null
```

## Examples

Additional imports for these examples

```ts
import { capsuleTriangleContact, CapsuleTriangleContact, Capsule, Triangle, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

A capsule stands 0.25 above a face and has a radius of 0.5, so it goes 0.25 into the face.

**In[1]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const capsule = new Capsule(new Vector3(0, 0, 0.25), new Vector3(0, 0, 2), 0.5);
const contact = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
console.log(contact.depth, contact.normal.toArray(), contact.pointOnTriangle.toArray());
assert.equal(contact.depth, 0.25);
assert.deepEqual(contact.normal.toArray(), [0, 0, 1]);
assert.ok(contact.pointOnTriangle.equalsApprox(new Vector3(0, 0, 0)));
```
**Out[1]=**
```text
0.25 [0,0,1] [0,0,0]
```

Without contact the result is `null`.

**In[2]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const capsule = new Capsule(new Vector3(0, 0, 1), new Vector3(0, 0, 2), 0.5);
const contact = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
console.log(contact);
assert.equal(contact, null);
```
**Out[2]=**
```text
null
```

### Scope

The normal points to the side of the capsule, for both sides of the triangle.

**In[3]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const depthAndNormal = (sign) => {
  const capsule = new Capsule(new Vector3(0, 0, 0.25 * sign), new Vector3(0, 0, 2 * sign), 0.5);
  const contact = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
  return [contact.depth, contact.normal.z];
};
const results = [depthAndNormal(1), depthAndNormal(-1)];
console.log(results);
assert.deepEqual(results, [[0.25, 1], [0.25, -1]]);
```
**Out[3]=**
```text
[[0.25,1],[0.25,-1]]
```

Contact with an edge. The capsule has equal ends, so it is a sphere.

**In[4]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const center = new Vector3(0, -2.5, 0);
const contact = capsuleTriangleContact(new Capsule(center, center.clone(), 1), face, new CapsuleTriangleContact());
console.log(contact.depth, contact.normal.y, contact.pointOnTriangle.y);
assert.equal(contact.depth, 0.5);
assert.equal(contact.normal.y, -1);
assert.equal(contact.pointOnTriangle.y, -2);
```
**Out[4]=**
```text
0.5 -1 -2
```

### Properties and Relations

When the segment does not touch the triangle, a move of the capsule by `normal * depth` leaves the two surfaces in contact, within rounding error. Here the depth becomes 0.

**In[5]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const capsule = new Capsule(new Vector3(0, 0, 0.25), new Vector3(0, 0, 2), 0.5);
const contact = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
capsule.translate(contact.normal.clone().scale(contact.depth));
const after = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
console.log(capsule.axis.start.z, after.depth);
assert.equal(capsule.axis.start.z, 0.5);
assert.equal(after.depth, 0);
```
**Out[5]=**
```text
0.5 0
```

The distance between the two points and `depth` add up to the radius.

**In[6]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const capsule = new Capsule(new Vector3(-3, 0, 0.5), new Vector3(3, 1, 1), 0.75);
const contact = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
const distance = contact.pointOnAxis.distanceTo(contact.pointOnTriangle);
const sum = distance + contact.depth;
console.log(sum.toFixed(3));
assert.ok(Math.abs(sum - 0.75) < 1e-12);
```
**Out[6]=**
```text
0.750
```

### Possible Issues

After a miss, `out` still holds the previous contact. Test the return value, not `out`.

**In[7]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const out = new CapsuleTriangleContact();
capsuleTriangleContact(new Capsule(new Vector3(0, 0, 0.25), new Vector3(0, 0, 2), 0.5), face, out);
const miss = capsuleTriangleContact(new Capsule(new Vector3(0, 0, 5), new Vector3(0, 0, 6), 0.5), face, out);
console.log(miss, out.depth);
assert.equal(miss, null);
assert.equal(out.depth, 0.25);
```
**Out[7]=**
```text
null 0.25
```

When the segment goes through the triangle, one move by `depth` does not separate the shapes. `depth` is only the radius, not the length of the part behind the face.

**In[8]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const capsule = new Capsule(new Vector3(0, 0, -1), new Vector3(0, 0, 3), 0.25);
const first = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
capsule.translate(first.normal.clone().scale(first.depth));
const second = capsuleTriangleContact(capsule, face, new CapsuleTriangleContact());
console.log(first.depth, second.depth, capsule.axis.start.z);
assert.equal(first.depth, 0.25);
assert.equal(second.depth, 0.25);
assert.equal(capsule.axis.start.z, -0.75);
```
**Out[8]=**
```text
0.25 0.25 -0.75
```

## See Also

[`CapsuleTriangleContact`](CapsuleTriangleContact-class-2.md) · [`Capsule`](Capsule.md) · [`Triangle`](Triangle.md) · [`boxIntersectsTriangle`](boxIntersectsTriangle.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/capsule-triangle.ts#L42`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/capsule-triangle.ts#L42)

<!-- END GENERATED -->
