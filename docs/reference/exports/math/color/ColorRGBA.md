[fourJS Reference](../../index.md) / [Color](index.md) / ColorRGBA

# ColorRGBA

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:94`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L94)

**Usage**

```ts
[red, green, blue, alpha]
```

`ColorRGBA` is a mutable four-element tuple that holds straight (non-premultiplied) red, green, blue and alpha components, each nominally in 0 to 1.

## Import

```ts
import type { ColorRGBA } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { ColorRGBA } from 'fourJS/math';
import type { ColorRGBA } from '@fourjs/math';
```

## Details

- The type is `[red: number, green: number, blue: number, alpha: number]`: a plain array, not a `Vector4`. A plain array can go to `uniform4fv` or `Float32Array.set` without an adapter.
- The color is straight, not premultiplied: the red, green and blue components are not scaled by the alpha.
- No color space is attached and no component is clamped. The code that holds the value must know whether the color components are sRGB-encoded or linear-light.
- Alpha is a coverage fraction, not a quantity of light. `srgbToLinearRGBA` and `linearToSrgbRGBA` copy it and apply the transfer curve only to the first three components.
- `parseColor` returns a new `ColorRGBA` when its `out` argument is omitted. `srgbToLinearRGBA` and `linearToSrgbRGBA` always write into a tuple that the caller supplies.

### TypeScript signatures

```ts
type ColorRGBA = [
  red: number,
  green: number,
  blue: number,
  alpha: number,
];
```

## Examples

Additional imports for these examples

```ts
import { parseColor, srgbToLinearRGBA, linearToSrgbRGBA, parseColorRGB } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Parse a CSS color with an alpha.

**In[1]:=**
```ts
console.log(parseColor('rgb(255 0 0 / 50%)'));
assert.deepEqual(parseColor('rgb(255 0 0 / 50%)'), [1, 0, 0, 0.5]);
```
**Out[1]=**
```text
[1,0,0,0.5]
```

Decode an authored color to linear-light. The alpha does not change.

**In[2]:=**
```ts
const working = srgbToLinearRGBA([0.5, 0.5, 0.5, 0.5], [0, 0, 0, 1]);
console.log(working.map((c) => c.toFixed(4)).join(' '));
assert.equal(working.map((c) => c.toFixed(4)).join(' '), '0.2140 0.2140 0.2140 0.5000');
assert.equal(working[3], 0.5);
```
**Out[2]=**
```text
0.2140 0.2140 0.2140 0.5000
```

### Scope

A `ColorRGBA` copies directly into packed vertex or uniform storage.

**In[3]:=**
```ts
const packed = new Float32Array(8);
packed.set(parseColor('red'), 0);
packed.set(parseColor('transparent'), 4);
console.log(packed);
assert.deepEqual(Array.from(packed), [1, 0, 0, 1, 0, 0, 0, 0]);
```
**Out[3]=**
```text
[1,0,0,1,0,0,0,0]
```

### Properties and Relations

The first three components equal the `ColorRGB` that `parseColorRGB` returns for the same string.

**In[4]:=**
```ts
const rgba = parseColor('teal');
const rgb = parseColorRGB('teal');
console.log(rgba.slice(0, 3).every((c, i) => c === rgb[i]), rgba.length, rgb.length);
assert.deepEqual(rgba.slice(0, 3), rgb);
assert.equal(rgba.length, 4);
assert.equal(rgb.length, 3);
```
**Out[4]=**
```text
true 4 3
```

Encoding and decoding keep the alpha exactly.

**In[5]:=**
```ts
const linear = [0.25, 0.5, 1, 0.3];
const encoded = linearToSrgbRGBA(linear, [0, 0, 0, 0]);
console.log(encoded[3] === linear[3]);
assert.equal(encoded[3], 0.3);
assert.equal(srgbToLinearRGBA(encoded, [0, 0, 0, 0])[3], 0.3);
```
**Out[5]=**
```text
true
```

### Possible Issues

The components are straight. Code that needs a premultiplied color must scale the first three components itself.

**In[6]:=**
```ts
const [r, g, b, a] = parseColor('rgb(255 0 0 / 50%)');
console.log([r, g, b, a], [r * a, g * a, b * a, a]);
assert.deepEqual([r, g, b, a], [1, 0, 0, 0.5]);
```
**Out[6]=**
```text
[1,0,0,0.5] [0.5,0,0,0.5]
```

The type does not clamp. A CSS string can give a component or an alpha above 1.

**In[7]:=**
```ts
console.log(parseColor('rgb(510 0 0 / 200%)'));
assert.deepEqual(parseColor('rgb(510 0 0 / 200%)'), [2, 0, 0, 2]);
```
**Out[7]=**
```text
[2,0,0,2]
```

## See Also

[`ColorRGB`](ColorRGB.md) · [`ColorSpace`](ColorSpace.md) · [`parseColor`](parseColor.md) · [`srgbToLinearRGBA`](srgbToLinearRGBA.md) · [`linearToSrgbRGBA`](linearToSrgbRGBA.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L94`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L94)

<!-- END GENERATED -->
