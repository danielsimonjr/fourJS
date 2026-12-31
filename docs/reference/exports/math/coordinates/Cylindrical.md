[fourJS Reference](../../index.md) / [Coordinates](index.md) / Cylindrical

# Cylindrical

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/cylindrical.ts:5`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/cylindrical.ts#L5)

**Usage**

```ts
new Cylindrical(radius = 1, theta = 0, y = 0)
```

`Cylindrical` is a mutable set of cylindrical coordinates about the Y axis: a distance `radius` from the axis, an azimuth `theta` in radians and a height `y`.

## Import

```ts
import { Cylindrical } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Cylindrical } from 'fourJS/math';
import { Cylindrical } from '@fourjs/math';
```

## Details

- `theta` is 0 on +Z and increases toward +X. This is a right-handed rotation about +Y.
- The Cartesian position is `(radius * sin(theta), y, radius * cos(theta))`. `Vector3.setFromCylindrical` does this conversion.
- `setFromVector3` and `setFromCartesianCoords` give a radius of 0 or more and an azimuth from -π to π. On the Y axis, `(0, y, 0)` gives an azimuth of 0.
- `radius` and `y` have the length unit of the caller.
- The constructor and `set` store the values without a check. They do not limit `theta` or reject a negative radius.
- `clone()` calls the constructor of the receiver without arguments and then copies the values.
- Mutating methods return the receiver and call the optional `onChanged` hook once. A direct field write does not call it, and `copy` and `clone` do not copy it.

### TypeScript signatures

```ts
class Cylindrical
new Cylindrical(radius?: number, theta?: number, y?: number): Cylindrical
```

## Public Members

<a id="member-radius"></a>
- `radius: number` — The distance from the Y axis. The constructor defaults it to 1.
<a id="member-theta"></a>
- `theta: number` — The azimuth in radians, from +Z toward +X. The constructor defaults it to 0.
<a id="member-y"></a>
- `y: number` — The height above the XZ plane. The constructor defaults it to 0.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional hook that mutating methods call once, after they write.
<a id="member-set"></a>
- `set(radius: number, theta: number, y: number): Cylindrical` — Sets the radius, the azimuth and the height.
<a id="member-copy"></a>
- `copy(other: Cylindrical): Cylindrical` — Copies the three values.
<a id="member-clone"></a>
- `clone(): Cylindrical` — Returns an independent object of the same class with the same values.
<a id="member-setfromvector3"></a>
- `setFromVector3(position: Vector3): Cylindrical` — Converts a Cartesian position.
<a id="member-setfromcartesiancoords"></a>
- `setFromCartesianCoords(x: number, y: number, z: number): Cylindrical` — Converts Cartesian components. The Y component becomes the height.

## Examples

Additional imports for these examples

```ts
import { Cylindrical, Vector3, Matrix4 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Convert a Cartesian position. The azimuth of +X is π/2.

**In[1]:=**
```ts
const c = new Cylindrical().setFromVector3(new Vector3(2, 5, 0));
console.log(c.radius, c.theta.toFixed(4), c.y);
assert.equal(c.radius, 2);
assert.equal(c.theta, Math.PI / 2);
assert.equal(c.y, 5);
```
**Out[1]=**
```text
2 1.5708 5
```

### Scope

Convert to a Cartesian position with `Vector3.setFromCylindrical`.

**In[2]:=**
```ts
const position = new Vector3().setFromCylindrical(new Cylindrical(2, Math.PI / 2, 3));
console.log(position.toArray().map((c) => c.toFixed(3)).join(' '));
assert.ok(position.equalsApprox(new Vector3(2, 3, 0), 1e-12));
assert.equal(position.y, 3);
```
**Out[2]=**
```text
2.000 3.000 0.000
```

Move around the Y axis at a constant height and distance.

**In[3]:=**
```ts
const c = new Cylindrical(1, 0, 2);
const stops = [];
for (let i = 0; i < 4; i++) {
  const p = new Vector3().setFromCylindrical(c);
  stops.push([Math.round(p.x) + 0, p.y, Math.round(p.z) + 0]);
  c.theta += Math.PI / 2;
}
console.log(stops);
assert.deepEqual(stops, [[0, 2, 1], [1, 2, 0], [0, 2, -1], [-1, 2, 0]]);
```
**Out[3]=**
```text
[[0,2,1],[1,2,0],[0,2,-1],[-1,2,0]]
```

### Properties and Relations

The azimuth is a right-handed rotation about +Y that starts at +Z.

**In[4]:=**
```ts
const turned = new Vector3(0, 0, 1).applyMatrix4(new Matrix4().makeRotationY(0.6));
const direct = new Vector3().setFromCylindrical(new Cylindrical(1, 0.6, 0));
const same = turned.equalsApprox(direct, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[4]=**
```text
true
```

`radius` is the distance from the Y axis. In `Spherical` it is the distance from the origin.

**In[5]:=**
```ts
const p = new Vector3(3, 12, 4);
const distances = [new Cylindrical().setFromVector3(p).radius, p.length()];
console.log(distances);
assert.deepEqual(distances, [5, 13]);
```
**Out[5]=**
```text
[5,13]
```

### Possible Issues

A conversion to Cartesian coordinates and back does not keep an azimuth outside -π to π.

**In[6]:=**
```ts
const start = new Cylindrical(1, 3 * Math.PI / 2, 0);
const back = new Cylindrical().setFromVector3(new Vector3().setFromCylindrical(start));
console.log((back.theta / Math.PI).toFixed(3));
assert.ok(Math.abs(back.theta + Math.PI / 2) < 1e-12);
```
**Out[6]=**
```text
-0.500
```

The third argument is the height, not a third Cartesian component. The order is radius, azimuth, height.

**In[7]:=**
```ts
const c = new Cylindrical(1, 2, 3);
console.log(c.radius, c.theta, c.y);
assert.deepEqual([c.radius, c.theta, c.y], [1, 2, 3]);
```
**Out[7]=**
```text
1 2 3
```

## See Also

[`Spherical`](Spherical.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Coordinates category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/cylindrical.ts#L5`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/cylindrical.ts#L5)

<!-- END GENERATED -->
