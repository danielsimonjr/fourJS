[fourJS Reference](../../index.md) / [Color](index.md) / linearToSrgbRGB

# linearToSrgbRGB

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:205`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L205)

**Usage**

```ts
linearToSrgbRGB(source, out)
```

`linearToSrgbRGB(source, out)` encodes the linear-light color `source` as sRGB, writes the result to `out`, and returns `out`.

## Import

```ts
import { linearToSrgbRGB } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { linearToSrgbRGB } from 'fourJS/math';
import { linearToSrgbRGB } from '@fourjs/math';
```

## Details

- Each of the first three components goes through `linearToSrgb`, so the same rules apply: negative input uses odd symmetry, nothing is clamped, and non-finite input passes through.
- The function reads and writes exactly three components. It has no alpha; use the RGBA form for a color with opacity.
- `out` is required. The function allocates nothing and returns the same `out` array.
- `source` and `out` can be the same array. The conversion then happens in place. When they are different arrays, `source` does not change.
- Use it on the CPU to compare or display linear-light values, such as a pixel that was read back from a linear render target.

### TypeScript signatures

```ts
function linearToSrgbRGB(source: readonly [number, number, number], out: ColorRGB): ColorRGB
```

## Examples

Additional imports for these examples

```ts
import { linearToSrgbRGB, srgbToLinearRGB, linearToSrgb } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Encode a linear-light color as sRGB.

**In[1]:=**
```ts
const out = [0, 0, 0];
linearToSrgbRGB([1, 0.25, 0], out);
console.log(out.map((c) => c.toFixed(4)).join(' '));
assert.equal(out.map((c) => c.toFixed(4)).join(' '), '1.0000 0.5371 0.0000');
```
**Out[1]=**
```text
1.0000 0.5371 0.0000
```

Convert a linear-light color to 8-bit channel values.

**In[2]:=**
```ts
const encoded = linearToSrgbRGB([0.5, 0.1, 0], [0, 0, 0]);
console.log(encoded.map((c) => Math.round(c * 255)));
assert.deepEqual(encoded.map((c) => Math.round(c * 255)), [188, 89, 0]);
```
**Out[2]=**
```text
[188,89,0]
```

### Scope

Convert in place: pass the same array as `source` and `out`.

**In[3]:=**
```ts
const color = [0.5, 0.25, 0];
linearToSrgbRGB(color, color);
console.log(color.map((c) => c.toFixed(4)).join(' '));
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '0.7354 0.5371 0.0000');
```
**Out[3]=**
```text
0.7354 0.5371 0.0000
```

Extended-range and negative components are converted, not clamped.

**In[4]:=**
```ts
const out = linearToSrgbRGB([4, -0.5, 1], [0, 0, 0]);
console.log(out.map((c) => c.toFixed(4)).join(' '));
assert.equal(out.map((c) => c.toFixed(4)).join(' '), '1.8248 -0.7354 1.0000');
```
**Out[4]=**
```text
1.8248 -0.7354 1.0000
```

### Properties and Relations

The color components equal `linearToSrgb` applied to each one.

**In[5]:=**
```ts
const source = [0.1, 0.5, 0.9];
const out = linearToSrgbRGB(source, [0, 0, 0]);
console.log([0, 1, 2].every((i) => out[i] === linearToSrgb(source[i])));
[0, 1, 2].forEach((i) => assert.equal(out[i], linearToSrgb(source[i])));
```
**Out[5]=**
```text
true
```

`srgbToLinearRGB` reverses the conversion, to within rounding error.

**In[6]:=**
```ts
const source = [0.1, 0.5, 0.9];
const back = srgbToLinearRGB(linearToSrgbRGB(source, [0, 0, 0]), [0, 0, 0]);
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
const color = [0.5, 0.5, 0.5];
linearToSrgbRGB(color, color);
console.log(color[0].toFixed(4));
linearToSrgbRGB(color, color);
console.log(color[0].toFixed(4));
const twice = [0.5, 0.5, 0.5];
linearToSrgbRGB(twice, twice);
assert.equal(twice[0].toFixed(4), '0.7354');
linearToSrgbRGB(twice, twice);
assert.equal(twice[0].toFixed(4), '0.8732');
```
**Out[7]=**
```text
0.7354
0.8732
```

`out` has no default. A call from plain JavaScript without it throws a `TypeError`.

**In[8]:=**
```ts
try {
  linearToSrgbRGB([1, 1, 1]);
} catch (e) {
  console.log(e.name);
}
assert.throws(() => linearToSrgbRGB([1, 1, 1]), { name: 'TypeError' });
```
**Out[8]=**
```text
TypeError
```

## See Also

[`srgbToLinearRGB`](srgbToLinearRGB.md) · [`linearToSrgb`](linearToSrgb.md) · [`srgbToLinear`](srgbToLinear.md) · [`ColorRGB`](ColorRGB.md) · [`parseColorRGB`](parseColorRGB.md) · [`ColorManagement`](ColorManagement.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L205`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L205)

<!-- END GENERATED -->
