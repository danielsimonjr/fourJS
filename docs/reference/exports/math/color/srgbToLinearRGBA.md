[fourJS Reference](../../index.md) / [Color](index.md) / srgbToLinearRGBA

# srgbToLinearRGBA

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:225`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L225)

**Usage**

```ts
srgbToLinearRGBA(source, out)
```

`srgbToLinearRGBA(source, out)` decodes the sRGB-encoded color `source` as linear-light, writes the result to `out`, and returns `out`; the alpha is copied without change.

## Import

```ts
import { srgbToLinearRGBA } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { srgbToLinearRGBA } from 'fourJS/math';
import { srgbToLinearRGBA } from '@fourjs/math';
```

## Details

- Each of the first three components goes through `srgbToLinear`, so the same rules apply: negative input uses odd symmetry, nothing is clamped, and non-finite input passes through.
- The alpha is copied from `source[3]` to `out[3]`. It is a coverage fraction, not a quantity of light, so the transfer curve does not apply to it.
- `out` is required. The function allocates nothing and returns the same `out` array.
- `source` and `out` can be the same array. The conversion then happens in place. When they are different arrays, `source` does not change.
- Use it on the result of `parseColor` before you give the color to a material or a light, because those take linear-light values.

### TypeScript signatures

```ts
function srgbToLinearRGBA(source: readonly [number, number, number, number], out: ColorRGBA): ColorRGBA
```

## Examples

Additional imports for these examples

```ts
import { srgbToLinearRGBA, linearToSrgbRGBA, srgbToLinear, parseColor } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Decode an authored CSS color to linear-light.

**In[1]:=**
```ts
const out = [0, 0, 0, 0];
srgbToLinearRGBA(parseColor('rgb(255 128 0 / 50%)'), out);
console.log(out.map((c) => c.toFixed(4)).join(' '));
assert.equal(out.map((c) => c.toFixed(4)).join(' '), '1.0000 0.2159 0.0000 0.5000');
```
**Out[1]=**
```text
1.0000 0.2159 0.0000 0.5000
```

The function returns `out`, so a call can go inside an expression.

**In[2]:=**
```ts
const out = [0, 0, 0, 0];
console.log(srgbToLinearRGBA([1, 0, 1, 1], out) === out, out);
assert.equal(srgbToLinearRGBA([1, 0, 1, 1], out), out);
assert.deepEqual(out, [1, 0, 1, 1]);
```
**Out[2]=**
```text
true [1,0,1,1]
```

### Scope

Convert in place: pass the same array as `source` and `out`.

**In[3]:=**
```ts
const color = [0.5, 0.25, 0, 0.5];
srgbToLinearRGBA(color, color);
console.log(color.map((c) => c.toFixed(4)).join(' '));
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '0.2140 0.0509 0.0000 0.5000');
```
**Out[3]=**
```text
0.2140 0.0509 0.0000 0.5000
```

Extended-range and negative components are converted, not clamped.

**In[4]:=**
```ts
const out = srgbToLinearRGBA([4, -0.5, 1, 1], [0, 0, 0, 0]);
console.log(out.map((c) => c.toFixed(4)).join(' '));
assert.equal(out.map((c) => c.toFixed(4)).join(' '), '25.3147 -0.2140 1.0000 1.0000');
```
**Out[4]=**
```text
25.3147 -0.2140 1.0000 1.0000
```

### Properties and Relations

The color components equal `srgbToLinear` applied to each one.

**In[5]:=**
```ts
const source = [0.1, 0.5, 0.9, 0.5];
const out = srgbToLinearRGBA(source, [0, 0, 0, 0]);
console.log([0, 1, 2].every((i) => out[i] === srgbToLinear(source[i])), out[3] === source[3]);
[0, 1, 2].forEach((i) => assert.equal(out[i], srgbToLinear(source[i])));
assert.equal(out[3], 0.5);
```
**Out[5]=**
```text
true true
```

`linearToSrgbRGBA` reverses the conversion, to within rounding error.

**In[6]:=**
```ts
const source = [0.1, 0.5, 0.9, 0.5];
const back = linearToSrgbRGBA(srgbToLinearRGBA(source, [0, 0, 0, 0]), [0, 0, 0, 0]);
console.log(back.every((c, i) => Math.abs(c - source[i]) < 1e-12));
source.forEach((c, i) => assert.ok(Math.abs(back[i] - c) < 1e-12));
```
**Out[6]=**
```text
true
```

### Possible Issues

The function cannot tell whether a color is already converted. A second call converts it again.

**In[7]:=**
```ts
const color = [0.5, 0.5, 0.5, 1];
srgbToLinearRGBA(color, color);
console.log(color[0].toFixed(4));
srgbToLinearRGBA(color, color);
console.log(color[0].toFixed(4));
const twice = [0.5, 0.5, 0.5, 1];
srgbToLinearRGBA(twice, twice);
assert.equal(twice[0].toFixed(4), '0.2140');
srgbToLinearRGBA(twice, twice);
assert.equal(twice[0].toFixed(4), '0.0376');
```
**Out[7]=**
```text
0.2140
0.0376
```

`out` has no default. A call from plain JavaScript without it throws a `TypeError`.

**In[8]:=**
```ts
try {
  srgbToLinearRGBA([1, 1, 1, 1]);
} catch (e) {
  console.log(e.name);
}
assert.throws(() => srgbToLinearRGBA([1, 1, 1, 1]), { name: 'TypeError' });
```
**Out[8]=**
```text
TypeError
```

## See Also

[`linearToSrgbRGBA`](linearToSrgbRGBA.md) · [`srgbToLinear`](srgbToLinear.md) · [`linearToSrgb`](linearToSrgb.md) · [`ColorRGBA`](ColorRGBA.md) · [`parseColor`](parseColor.md) · [`ColorManagement`](ColorManagement.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L225`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L225)

<!-- END GENERATED -->
