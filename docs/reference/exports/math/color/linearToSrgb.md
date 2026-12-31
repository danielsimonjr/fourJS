[fourJS Reference](../../index.md) / [Color](index.md) / linearToSrgb

# linearToSrgb

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:170`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L170)

**Usage**

```ts
linearToSrgb(component)
```

`linearToSrgb(component)` encodes one linear-light color component as sRGB with the IEC 61966-2-1 piecewise transfer function; it is the inverse of `srgbToLinear`.

## Import

```ts
import { linearToSrgb } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { linearToSrgb } from 'fourJS/math';
import { linearToSrgb } from '@fourjs/math';
```

## Details

- With `m = Math.abs(component)`, the magnitude of the result is `m * 12.92` when `m` is at most 0.0031308, and `1.055 * m ** (1 / 2.4) - 0.055` above that. The result has the sign of `component`.
- The function extends to negative input by odd symmetry: `linearToSrgb(-x)` equals `-linearToSrgb(x)`.
- Nothing is clamped. Clamp the result before you store it as an unsigned byte.
- Non-finite input passes through: `NaN` gives `NaN`, and an infinity gives the same infinity. The function never throws.
- Apply the function to color components only. `linearToSrgbRGBA` encodes the color and copies the alpha.

### TypeScript signatures

```ts
function linearToSrgb(component: number): number
```

## Examples

Additional imports for these examples

```ts
import { linearToSrgb, srgbToLinear, linearToSrgbRGB, ColorManagement } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Encode a linear intensity. About 21% of full light is the middle of the sRGB scale.

**In[1]:=**
```ts
console.log(linearToSrgb(0), linearToSrgb(1).toFixed(6));
console.log(linearToSrgb(0.21404114048223255).toFixed(6));
assert.equal(linearToSrgb(0), 0);
assert.ok(Math.abs(linearToSrgb(1) - 1) < 1e-6);
assert.ok(Math.abs(linearToSrgb(0.21404114048223255) - 0.5) < 1e-6);
```
**Out[1]=**
```text
0 1.000000
0.500000
```

Encode a linear value as an 8-bit channel.

**In[2]:=**
```ts
console.log(Math.round(linearToSrgb(0.5) * 255));
assert.equal(Math.round(linearToSrgb(0.5) * 255), 188);
```
**Out[2]=**
```text
188
```

### Scope

Small values use the linear segment, which multiplies by 12.92.

**In[3]:=**
```ts
console.log(linearToSrgb(0.003) === 0.003 * 12.92);
console.log(linearToSrgb(0.004) === 0.004 * 12.92);
assert.equal(linearToSrgb(0.003), 0.003 * 12.92);
assert.notEqual(linearToSrgb(0.004), 0.004 * 12.92);
```
**Out[3]=**
```text
true
false
```

Negative and extended-range input is encoded, not clamped.

**In[4]:=**
```ts
console.log(linearToSrgb(-0.25).toFixed(6));
console.log(linearToSrgb(4).toFixed(6));
assert.equal(linearToSrgb(-0.25).toFixed(6), "-0.537099");
assert.equal(linearToSrgb(4).toFixed(6), "1.824796");
```
**Out[4]=**
```text
-0.537099
1.824796
```

### Properties and Relations

`srgbToLinear` reverses the encoding, to within rounding error.

**In[5]:=**
```ts
const worst = Math.max(
  ...[-1, 0.001, 0.2, 0.5, 0.9, 3].map((c) => Math.abs(srgbToLinear(linearToSrgb(c)) - c)),
);
console.log(worst < 1e-12);
assert.ok(worst < 1e-12);
```
**Out[5]=**
```text
true
```

`linearToSrgbRGB` applies this function to each component.

**In[6]:=**
```ts
const source = [0.2, 0.4, 0.6];
const encoded = linearToSrgbRGB(source, [0, 0, 0]);
console.log(encoded.every((c, i) => c === linearToSrgb(source[i])));
assert.deepEqual(encoded, source.map(linearToSrgb));
```
**Out[6]=**
```text
true
```

### Possible Issues

An extended-range result does not fit in a byte. Clamp it first.

**In[7]:=**
```ts
const encoded = linearToSrgb(4);
console.log(Math.round(encoded * 255), Math.round(Math.min(1, Math.max(0, encoded)) * 255));
assert.equal(Math.round(encoded * 255), 465);
assert.equal(Math.round(Math.min(1, Math.max(0, encoded)) * 255), 255);
```
**Out[7]=**
```text
465 255
```

`ColorManagement` encodes with rounded constants. For a linear value of 0.25, its result differs from this function by about 5.5e-6.

**In[8]:=**
```ts
const [managed] = new ColorManagement().convert([0.25, 0.25, 0.25], 'linear', 'srgb');
console.log(linearToSrgb(0.25).toFixed(7), managed.toFixed(7));
assert.equal(linearToSrgb(0.25).toFixed(7), "0.5370987");
assert.equal(managed.toFixed(7), "0.5371042");
assert.ok(Math.abs(Math.abs(managed - linearToSrgb(0.25)) - 5.5e-6) < 1e-7);
```
**Out[8]=**
```text
0.5370987 0.5371042
```

## See Also

[`srgbToLinear`](srgbToLinear.md) · [`linearToSrgbRGB`](linearToSrgbRGB.md) · [`linearToSrgbRGBA`](linearToSrgbRGBA.md) · [`ColorManagement`](ColorManagement.md) · [`ColorSpace`](ColorSpace.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L170`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L170)

<!-- END GENERATED -->
