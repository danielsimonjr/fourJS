[fourJS Reference](../../index.md) / [Geometry](index.md) / CapsuleTriangleContact

# CapsuleTriangleContact

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/capsule-triangle.ts:6`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/capsule-triangle.ts#L6)

**Usage**

```ts
new CapsuleTriangleContact()
```

`CapsuleTriangleContact` is the output object of `capsuleTriangleContact`. It holds a pair of closest points, the direction between them and the contact depth.

## Import

```ts
import { CapsuleTriangleContact } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { CapsuleTriangleContact } from 'fourJS/math';
import { CapsuleTriangleContact } from '@fourjs/math';
```

## Details

- The constructor takes no arguments. All vectors start at `(0, 0, 0)` and `depth` starts at 0.
- The object owns its three vectors. `capsuleTriangleContact` writes into them, so you can use one object for many tests.
- `normal` points from the triangle to the axis of the capsule. It usually has unit length. When the two points are the same and the calculated cross product of the triangle is exactly zero, it is zero. When a squared length underflows, `normal` can have the wrong length or direction.
- `depth` is the radius of the capsule minus the distance between the two points. After a contact it is from 0 to the radius.
- The object has no field that tells if there was a contact. Only the return value of `capsuleTriangleContact` gives this.

### TypeScript signatures

```ts
class CapsuleTriangleContact
new CapsuleTriangleContact(): CapsuleTriangleContact
```

## Public Members

<a id="member-pointonaxis"></a>
- `readonly pointOnAxis: Vector3` — The closest point on the central segment of the capsule.
<a id="member-pointontriangle"></a>
- `readonly pointOnTriangle: Vector3` — The closest point on the triangle: on its face, on an edge or at a vertex.
<a id="member-normal"></a>
- `readonly normal: Vector3` — The direction from the triangle to the axis. It usually has unit length. When the two points are the same, it is the calculated face normal or its opposite.
<a id="member-depth"></a>
- `depth: number` — The radius of the capsule minus the distance between the two points.
<a id="member-copy"></a>
- `copy(contact: CapsuleTriangleContact): CapsuleTriangleContact` — Copies the points, the normal and the depth of another contact into the existing vectors.

## Examples

Additional imports for these examples

```ts
import { CapsuleTriangleContact, capsuleTriangleContact, Capsule, Triangle, Vector3 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Give the object to `capsuleTriangleContact` and read the result from it.

**In[1]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const contact = new CapsuleTriangleContact();
const capsule = new Capsule(new Vector3(0, 0, 0.25), new Vector3(0, 0, 2), 0.5);
const touching = capsuleTriangleContact(capsule, face, contact) !== null;
console.log(touching, contact.depth, contact.normal.toArray());
assert.equal(touching, true);
assert.equal(contact.depth, 0.25);
assert.deepEqual(contact.normal.toArray(), [0, 0, 1]);
```
**Out[1]=**
```text
true 0.25 [0,0,1]
```

### Scope

Use one object for several tests, and copy the deepest contact.

**In[2]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const contact = new CapsuleTriangleContact();
const deepest = new CapsuleTriangleContact();
for (const z of [0.4, 0.1, 0.3]) {
  const capsule = new Capsule(new Vector3(0, 0, z), new Vector3(0, 0, 2), 0.5);
  if (capsuleTriangleContact(capsule, face, contact) && contact.depth > deepest.depth) deepest.copy(contact);
}
console.log(deepest.depth, deepest.pointOnAxis.z);
assert.equal(deepest.depth, 0.4);
assert.equal(deepest.pointOnAxis.z, 0.1);
```
**Out[2]=**
```text
0.4 0.1
```

### Properties and Relations

`normal` times the distance goes from `pointOnTriangle` to `pointOnAxis`.

**In[3]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const contact = new CapsuleTriangleContact();
capsuleTriangleContact(new Capsule(new Vector3(-3, 0, 0.5), new Vector3(3, 1, 1), 0.75), face, contact);
const distance = 0.75 - contact.depth;
const rebuilt = contact.pointOnTriangle.clone().addScaled(contact.normal, distance);
const same = rebuilt.equalsApprox(contact.pointOnAxis, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[3]=**
```text
true
```

### Possible Issues

A new object looks like a contact with a depth of 0. Do not use it before a test returns a contact.

**In[4]:=**
```ts
const contact = new CapsuleTriangleContact();
console.log(contact.depth, contact.normal.toArray());
assert.equal(contact.depth, 0);
assert.deepEqual(contact.normal.toArray(), [0, 0, 0]);
```
**Out[4]=**
```text
0 [0,0,0]
```

The next contact overwrites the vectors. A reference to `contact.normal` is not a copy.

**In[5]:=**
```ts
const face = new Triangle(new Vector3(-2, -2, 0), new Vector3(2, -2, 0), new Vector3(0, 2, 0));
const contact = new CapsuleTriangleContact();
capsuleTriangleContact(new Capsule(new Vector3(0, 0, 0.25), new Vector3(0, 0, 2), 0.5), face, contact);
const reference = contact.normal;
const saved = contact.normal.clone();
capsuleTriangleContact(new Capsule(new Vector3(0, 0, -0.25), new Vector3(0, 0, -2), 0.5), face, contact);
console.log(reference.z, saved.z);
assert.equal(reference.z, -1);
assert.equal(saved.z, 1);
```
**Out[5]=**
```text
-1 1
```

## See Also

[`capsuleTriangleContact`](capsuleTriangleContact.md) · [`Capsule`](Capsule.md) · [`Triangle`](Triangle.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/capsule-triangle.ts#L6`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/capsule-triangle.ts#L6)

<!-- END GENERATED -->
