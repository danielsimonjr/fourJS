[fourJS Reference](../../index.md) / [Geometry](index.md) / rayTriangleParameter

# rayTriangleParameter

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/ray-triangle.ts:4`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/ray-triangle.ts#L4)

**Usage**

```ts
rayTriangleParameter(origin, direction, a, b, c, side = "double", barycentric?)
```

`rayTriangleParameter(origin, direction, a, b, c, side?, barycentric?)` returns the parameter `t` at which the ray `origin + t * direction` meets the triangle, or -1 when it misses.

## Import

```ts
import { rayTriangleParameter } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { rayTriangleParameter } from 'fourJS/math';
import { rayTriangleParameter } from '@fourjs/math';
```

## Details

- `t` counts lengths of `direction`, so it is a distance only for a unit direction. The direction does not need unit length.
- `side` is `"front"`, `"back"` or `"double"`. The front side is the side from which the vertices `a`, `b`, `c` are counter-clockwise.
- A hit writes the weights of `a`, `b` and `c` to the `x`, `y` and `z` of the optional vector `barycentric`. The weights add up to 1. A miss does not change the vector.
- The edges are part of the triangle. Two triangles that share an edge calculate it from the same two vertices, so a ray cannot go between them.
- The result is -1 for a triangle behind the origin and for a zero direction. It is also -1 when the area of the triangle, as seen along the ray, is calculated as exactly 0. A ray in the plane of the triangle has this area, but rounding can turn such a ray into a hit.
- The function does not change the ray or the vertices and does not write a hit point. Use `Ray.at` with the result, or use `Ray.intersectTriangle`.

### TypeScript signatures

```ts
function rayTriangleParameter(origin: Vector3, direction: Vector3, a: Vector3, b: Vector3, c: Vector3, side?: "front" | "back" | "double", barycentric?: Vector3): number
```

## Examples

Additional imports for these examples

```ts
import { rayTriangleParameter, Vector3, Ray } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Find where a ray meets a triangle.

**In[1]:=**
```ts
const [a, b, c] = [new Vector3(-1, -1, -5), new Vector3(1, -1, -5), new Vector3(0, 1, -5)];
const t = rayTriangleParameter(new Vector3(0, 0, 0), new Vector3(0, 0, -1), a, b, c);
console.log(t);
assert.equal(t, 5);
```
**Out[1]=**
```text
5
```

Get the barycentric weights of the hit, in the order a, b, c.

**In[2]:=**
```ts
const [a, b, c] = [new Vector3(-1, -1, -5), new Vector3(1, -1, -5), new Vector3(0, 1, -5)];
const weights = new Vector3();
rayTriangleParameter(new Vector3(0, 0, 0), new Vector3(0, 0, -1), a, b, c, 'double', weights);
console.log(weights.toArray());
assert.deepEqual(weights.toArray(), [0.25, 0.25, 0.5]);
```
**Out[2]=**
```text
[0.25,0.25,0.5]
```

### Scope

Select the side. The vertices are counter-clockwise when you look from +Z, so a ray along -Z arrives at the front.

**In[3]:=**
```ts
const [a, b, c] = [new Vector3(-1, -1, -5), new Vector3(1, -1, -5), new Vector3(0, 1, -5)];
const rows = ['front', 'back', 'double'].map((side) => {
  const fromFront = rayTriangleParameter(new Vector3(0, 0, 0), new Vector3(0, 0, -1), a, b, c, side);
  const fromBack = rayTriangleParameter(new Vector3(0, 0, -8), new Vector3(0, 0, 1), a, b, c, side);
  return [side, fromFront, fromBack];
});
console.log(rows.map((row) => row.join(' ')).join('\n'));
assert.deepEqual(rows, [['front', 5, -1], ['back', -1, 3], ['double', 5, 3]]);
```
**Out[3]=**
```text
front 5 -1
back -1 3
double 5 3
```

The result counts lengths of the direction vector.

**In[4]:=**
```ts
const [a, b, c] = [new Vector3(-1, -1, -5), new Vector3(1, -1, -5), new Vector3(0, 1, -5)];
const t = rayTriangleParameter(new Vector3(0, 0, 0), new Vector3(0, 0, -2), a, b, c);
console.log(t);
assert.equal(t, 2.5);
```
**Out[4]=**
```text
2.5
```

### Properties and Relations

The weighted sum of the vertices is the point at the parameter `t`.

**In[5]:=**
```ts
const [a, b, c] = [new Vector3(-2, -1, -4), new Vector3(3, -1, -6), new Vector3(0, 2, -5)];
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(0.1, 0.05, -1));
const w = new Vector3();
const t = rayTriangleParameter(ray.origin, ray.direction, a, b, c, 'double', w);
const sum = new Vector3().addScaled(a, w.x).addScaled(b, w.y).addScaled(c, w.z);
const same = sum.equalsApprox(ray.at(t, new Vector3()), 1e-12);
console.log(same);
assert.equal(same, true);
assert.ok(t > 0);
```
**Out[5]=**
```text
true
```

A ray through the common edge of two triangles hits both of them.

**In[6]:=**
```ts
const p = [new Vector3(-1, -1, 0), new Vector3(1, -1, 0), new Vector3(1, 1, 0), new Vector3(-1, 1, 0)];
const [origin, direction] = [new Vector3(0, 0, 3), new Vector3(0, 0, -1)];
const hits = [
  rayTriangleParameter(origin, direction, p[0], p[1], p[2]),
  rayTriangleParameter(origin, direction, p[0], p[2], p[3]),
];
console.log(hits);
assert.deepEqual(hits, [3, 3]);
```
**Out[6]=**
```text
[3,3]
```

### Possible Issues

A miss leaves the old values in `barycentric`. Test the return value first.

**In[7]:=**
```ts
const [a, b, c] = [new Vector3(-1, -1, -5), new Vector3(1, -1, -5), new Vector3(0, 1, -5)];
const weights = new Vector3(9, 9, 9);
const t = rayTriangleParameter(new Vector3(5, 0, 0), new Vector3(0, 0, -1), a, b, c, 'double', weights);
console.log(t, weights.toArray());
assert.equal(t, -1);
assert.deepEqual(weights.toArray(), [9, 9, 9]);
```
**Out[7]=**
```text
-1 [9,9,9]
```

Do not rely on the result for a ray in the plane of the triangle. The first ray goes through its triangle but misses. For the second one, rounding gives a hit.

**In[8]:=**
```ts
const [a, b, c] = [new Vector3(-1, -1, -5), new Vector3(1, -1, -5), new Vector3(0, 1, -5)];
const flat = rayTriangleParameter(new Vector3(-5, 0, -5), new Vector3(1, 0, 0), a, b, c);
const [d, e, f] = [new Vector3(-1, -1, -0.9), new Vector3(1, -1, 0.9), new Vector3(0, 1, 0)];
const sloped = rayTriangleParameter(new Vector3(-3, 0, -2.7), new Vector3(1, 0.05, 0.9), d, e, f);
console.log(flat, sloped >= 0);
assert.equal(flat, -1);
assert.ok(sloped >= 0);
```
**Out[8]=**
```text
-1 true
```

## See Also

[`Ray`](Ray.md) · [`Triangle`](Triangle.md) · [`rayBoxParameter`](rayBoxParameter.md) · [`boxIntersectsTriangle`](boxIntersectsTriangle.md)

## Reference

- [Public API index](../../../API.md)
- [Geometry category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/ray-triangle.ts#L4`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/ray-triangle.ts#L4)

<!-- END GENERATED -->
