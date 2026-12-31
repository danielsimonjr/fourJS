[fourJS Reference](../../index.md) / [Color](index.md) / srgbToLinear

# srgbToLinear

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:151`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L151)

**Usage**

```ts
srgbToLinear(component)
```

`srgbToLinear(component)` decodes one sRGB-encoded color component to linear-light with the IEC 61966-2-1 piecewise transfer function.

## Import

```ts
import { srgbToLinear } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { srgbToLinear } from 'fourJS/math';
import { srgbToLinear } from '@fourjs/math';
```

## Details

- With `m = Math.abs(component)`, the magnitude of the result is `m / 12.92` when `m` is at most 0.04045, and `((m + 0.055) / 1.055) ** 2.4` above that. The result has the sign of `component`.
- The function extends to negative input by odd symmetry: `srgbToLinear(-x)` equals `-srgbToLinear(x)`.
- Nothing is clamped. An input above 1 gives a result above 1, so extended-range colors keep their values.
- Non-finite input passes through: `NaN` gives `NaN`, and an infinity gives the same infinity. The function never throws.
- Apply the function to color components only. An alpha is a coverage fraction and must not go through the curve; `srgbToLinearRGBA` copies it.

### TypeScript signatures

```ts
function srgbToLinear(component: number): number
```

## Examples

Additional imports for these examples

```ts
import { srgbToLinear, linearToSrgb, srgbToLinearRGB } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

The end points are fixed, but the middle of the sRGB scale is about 21% of full light.

**In[1]:=**
```ts
console.log(srgbToLinear(0), srgbToLinear(1));
console.log(srgbToLinear(0.5).toFixed(6));
assert.equal(srgbToLinear(0), 0);
assert.equal(srgbToLinear(1), 1);
assert.equal(srgbToLinear(0.5).toFixed(6), "0.214041");
```
**Out[1]=**
```text
0 1
0.214041
```

Decode an 8-bit channel value.

**In[2]:=**
```ts
console.log(srgbToLinear(188 / 255).toFixed(4));
assert.equal(srgbToLinear(188 / 255).toFixed(4), "0.5029");
```
**Out[2]=**
```text
0.5029
```

### Scope

Small values use the linear segment, which divides by 12.92.

**In[3]:=**
```ts
console.log(srgbToLinear(0.04) === 0.04 / 12.92);
console.log(srgbToLinear(0.05) === 0.05 / 12.92);
assert.equal(srgbToLinear(0.04), 0.04 / 12.92);
assert.notEqual(srgbToLinear(0.05), 0.05 / 12.92);
```
**Out[3]=**
```text
true
false
```

Negative and extended-range input is decoded, not clamped.

**In[4]:=**
```ts
console.log(srgbToLinear(-0.5).toFixed(6));
console.log(srgbToLinear(2).toFixed(6));
assert.equal(srgbToLinear(-0.5).toFixed(6), "-0.214041");
assert.equal(srgbToLinear(2).toFixed(6), "4.953846");
```
**Out[4]=**
```text
-0.214041
4.953846
```

### Properties and Relations

`linearToSrgb` is the inverse, to within rounding error.

**In[5]:=**
```ts
const worst = Math.max(
  ...[-1, 0.02, 0.2, 0.5, 0.9, 3].map((c) => Math.abs(linearToSrgb(srgbToLinear(c)) - c)),
);
console.log(worst < 1e-12);
assert.ok(worst < 1e-12);
```
**Out[5]=**
```text
true
```

`srgbToLinearRGB` applies this function to each component.

**In[6]:=**
```ts
const source = [0.2, 0.4, 0.6];
const linear = srgbToLinearRGB(source, [0, 0, 0]);
console.log(linear.every((c, i) => c === srgbToLinear(source[i])));
assert.deepEqual(linear, source.map(srgbToLinear));
```
**Out[6]=**
```text
true
```

### Possible Issues

The input scale is 0 to 1. A byte value from 0 to 255 is not an error, but the result is far out of range.

**In[7]:=**
```ts
console.log(srgbToLinear(128 / 255).toFixed(4));
console.log(srgbToLinear(128) > 1000);
assert.equal(srgbToLinear(128 / 255).toFixed(4), "0.2159");
assert.ok(srgbToLinear(128) > 1000);
```
**Out[7]=**
```text
0.2159
true
```

Non-finite input is not reported. It goes through to the result.

**In[8]:=**
```ts
console.log(String(srgbToLinear(NaN)), String(srgbToLinear(-Infinity)));
assert.equal(srgbToLinear(NaN), NaN);
assert.equal(srgbToLinear(-Infinity), -Infinity);
```
**Out[8]=**
```text
NaN -Infinity
```

## See Also

[`linearToSrgb`](linearToSrgb.md) · [`srgbToLinearRGB`](srgbToLinearRGB.md) · [`srgbToLinearRGBA`](srgbToLinearRGBA.md) · [`parseColor`](parseColor.md) · [`ColorSpace`](ColorSpace.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L151`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L151)

<!-- END GENERATED -->
