[fourJS Reference](../../index.md) / [Coordinates](index.md) / Spherical

# Spherical

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/spherical.ts:7`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/spherical.ts#L7)

**Usage**

```ts
new Spherical(radius = 1, phi = 0, theta = 0)
```

`Spherical` is a mutable set of spherical coordinates: a distance `radius` from the origin, a polar angle `phi` from +Y and an azimuth `theta` about the Y axis, both in radians.

## Import

```ts
import { Spherical } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { Spherical } from 'fourJS/math';
import { Spherical } from '@fourjs/math';
```

## Details

- `phi` is 0 at +Y, π/2 on the XZ plane and π at -Y. `theta` is 0 on +Z and increases toward +X, which is a right-handed rotation about +Y.
- The Cartesian position is `(radius * sin(phi) * sin(theta), radius * cos(phi), radius * sin(phi) * cos(theta))`. `Vector3.setFromSpherical` does this conversion.
- `setFromVector3` and `setFromCartesianCoords` give a radius of 0 or more, a polar angle from 0 to π and an azimuth from -π to π. The origin gives zero for all three values.
- `makeSafe()` limits `phi` to the range from 1e-6 to π - 1e-6. It does not change `radius` or `theta`.
- The constructor and `set` store the values without a check. They do not limit the angles or reject a negative radius.
- `clone()` calls the constructor of the receiver without arguments and then copies the values.
- Mutating methods return the receiver and call the optional `onChanged` hook once. A direct field write does not call it, and `copy` and `clone` do not copy it.

### TypeScript signatures

```ts
class Spherical
new Spherical(radius?: number, phi?: number, theta?: number): Spherical
```

## Public Members

<a id="member-radius"></a>
- `radius: number` — The distance from the origin. The constructor defaults it to 1.
<a id="member-phi"></a>
- `phi: number` — The polar angle from +Y in radians. The constructor defaults it to 0.
<a id="member-theta"></a>
- `theta: number` — The azimuth in radians, from +Z toward +X. The constructor defaults it to 0.
<a id="member-onchanged"></a>
- `onChanged?: () => void` — Optional hook that mutating methods call once, after they write.
<a id="member-set"></a>
- `set(radius: number, phi: number, theta: number): Spherical` — Sets the radius, the polar angle and the azimuth.
<a id="member-copy"></a>
- `copy(other: Spherical): Spherical` — Copies the three values.
<a id="member-clone"></a>
- `clone(): Spherical` — Returns an independent object of the same class with the same values.
<a id="member-makesafe"></a>
- `makeSafe(): Spherical` — Keeps `phi` at least 1e-6 radians from 0 and from π.
<a id="member-setfromvector3"></a>
- `setFromVector3(position: Vector3): Spherical` — Converts a Cartesian position.
<a id="member-setfromcartesiancoords"></a>
- `setFromCartesianCoords(x: number, y: number, z: number): Spherical` — Converts Cartesian components. The origin gives zero for all three values.

## Examples

Additional imports for these examples

```ts
import { Spherical, Vector3, Matrix4 } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Convert a Cartesian position. The point on +X has a polar angle of π/2 and an azimuth of π/2.

**In[1]:=**
```ts
const s = new Spherical().setFromVector3(new Vector3(2, 0, 0));
console.log(s.radius, s.phi.toFixed(4), s.theta.toFixed(4));
assert.equal(s.radius, 2);
assert.ok(Math.abs(s.phi - Math.PI / 2) < 1e-12);
assert.ok(Math.abs(s.theta - Math.PI / 2) < 1e-12);
```
**Out[1]=**
```text
2 1.5708 1.5708
```

### Scope

Convert to a Cartesian position with `Vector3.setFromSpherical`.

**In[2]:=**
```ts
const position = new Vector3().setFromSpherical(new Spherical(2, Math.PI / 3, 0));
console.log(position.toArray().map((c) => c.toFixed(3)).join(' '));
assert.ok(position.equalsApprox(new Vector3(0, 1, Math.sqrt(3)), 1e-12));
assert.equal(position.z.toFixed(3), '1.732');
```
**Out[2]=**
```text
0.000 1.000 1.732
```

Keep the polar angle away from the poles, for example before a look-at calculation with +Y as the up direction.

**In[3]:=**
```ts
const top = new Spherical(5, 0, 1).makeSafe();
const bottom = new Spherical(5, 4, 1).makeSafe();
console.log(top.phi, (Math.PI - bottom.phi).toFixed(7), top.theta);
assert.equal(top.phi, 1e-6);
assert.ok(Math.abs(Math.PI - bottom.phi - 1e-6) < 1e-12);
assert.equal(top.theta, 1);
```
**Out[3]=**
```text
0.000001 0.0000010 1
```

### Properties and Relations

The two conversions are inverse operations for an ordinary point.

**In[4]:=**
```ts
const p = new Vector3(1, -2, 3);
const back = new Vector3().setFromSpherical(new Spherical().setFromVector3(p));
const same = back.equalsApprox(p, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[4]=**
```text
true
```

`theta` is the same angle as in `Cylindrical`: a right-handed rotation about +Y that starts at +Z.

**In[5]:=**
```ts
const turned = new Vector3(0, 0, 1).applyMatrix4(new Matrix4().makeRotationY(0.6));
const direct = new Vector3().setFromSpherical(new Spherical(1, Math.PI / 2, 0.6));
const same = turned.equalsApprox(direct, 1e-12);
console.log(same);
assert.equal(same, true);
```
**Out[5]=**
```text
true
```

### Possible Issues

The second argument is the polar angle and the third is the azimuth. If you exchange them, the result is a different point.

**In[6]:=**
```ts
const quarter = Math.PI / 2;
const equator = new Vector3().setFromSpherical(new Spherical(1, quarter, 0));
const pole = new Vector3().setFromSpherical(new Spherical(1, 0, quarter));
const text = [equator, pole].map((v) => v.toArray().map((c) => Math.round(c) + 0).join(' ')).join(' | ');
console.log(text);
assert.equal(text, '0 0 1 | 0 1 0');
```
**Out[6]=**
```text
0 0 1 | 0 1 0
```

A Cartesian point on the Y axis has no azimuth, so a conversion through it loses `theta`.

**In[7]:=**
```ts
const s = new Spherical(3, 0, 1.2);
const back = new Spherical().setFromVector3(new Vector3().setFromSpherical(s));
console.log(back.radius, back.phi, back.theta);
assert.deepEqual([back.radius, back.phi, back.theta], [3, 0, 0]);
```
**Out[7]=**
```text
3 0 0
```

## See Also

[`Cylindrical`](Cylindrical.md) · [`Vector3`](../vectors/Vector3.md)

## Reference

- [Public API index](../../../API.md)
- [Coordinates category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/spherical.ts#L7`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/spherical.ts#L7)

<!-- END GENERATED -->
