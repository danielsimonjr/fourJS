[fourJS Reference](../../index.md) / [Color](index.md) / rgbToHSL

# rgbToHSL

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:477`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L477)

**Usage**

```ts
rgbToHSL(rgb, out)
```

`rgbToHSL([r, g, b], out)` converts red, green and blue components in 0 to 1 to a hue in turns, a saturation and a lightness, writes them to `out`, and returns `out`.

## Import

```ts
import { rgbToHSL } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { rgbToHSL } from 'fourJS/math';
import { rgbToHSL } from '@fourjs/math';
```

## Details

- The lightness is the mean of the largest and the smallest component.
- The hue is in turns, in the range 0 to 1. A gray, in which all three components are equal, has a hue of 0 and a saturation of 0.
- The input must be normalized to 0 to 1. The function does not check or clamp it; components outside that range can give a saturation that is outside 0 to 1 or not finite.
- No color-space conversion takes place. The same color gives different HSL values for its sRGB-encoded and its linear-light components.
- `out` is required. The function allocates no result array and returns the same `out`. It reads `rgb` before the first write, so `rgb` and `out` can be the same array.

### TypeScript signatures

```ts
function rgbToHSL([r, g, b]: Readonly<ColorRGB>, out: ColorHSL): ColorHSL
```

## Examples

Additional imports for these examples

```ts
import { rgbToHSL, hslToRGB, parseColorRGB, srgbToLinearRGB } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Convert a named color.

**In[1]:=**
```ts
console.log(rgbToHSL(parseColorRGB('lime'), [0, 0, 0]));
console.log(rgbToHSL(parseColorRGB('maroon'), [0, 0, 0]).map((c) => c.toFixed(4)).join(' '));
assert.deepEqual(rgbToHSL(parseColorRGB('lime'), [0, 0, 0]), [1 / 3, 1, 0.5]);
assert.equal(rgbToHSL(parseColorRGB('maroon'), [0, 0, 0]).map((c) => c.toFixed(4)).join(' '), '0.0000 1.0000 0.2510');
```
**Out[1]=**
```text
[0.3333333333333333,1,0.5]
0.0000 1.0000 0.2510
```

Read the hue in degrees.

**In[2]:=**
```ts
const [hue] = rgbToHSL([0, 1, 1], [0, 0, 0]);
console.log(hue * 360);
assert.equal(hue * 360, 180);
```
**Out[2]=**
```text
180
```

### Scope

A gray has a hue of 0 and a saturation of 0.

**In[3]:=**
```ts
console.log(rgbToHSL([0.25, 0.25, 0.25], [0, 0, 0]));
console.log(rgbToHSL([1, 1, 1], [0, 0, 0]));
assert.deepEqual(rgbToHSL([0.25, 0.25, 0.25], [0, 0, 0]), [0, 0, 0.25]);
assert.deepEqual(rgbToHSL([1, 1, 1], [0, 0, 0]), [0, 0, 1]);
```
**Out[3]=**
```text
[0,0,0.25]
[0,0,1]
```

Convert in place.

**In[4]:=**
```ts
const color = [0, 0, 0.5];
console.log(rgbToHSL(color, color) === color, color.map((c) => c.toFixed(4)).join(' '));
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '0.6667 1.0000 0.2500');
```
**Out[4]=**
```text
true 0.6667 1.0000 0.2500
```

### Properties and Relations

`hslToRGB` is the inverse. Use the pair to rotate a hue.

**In[5]:=**
```ts
const hsl = rgbToHSL([1, 0, 0], [0, 0, 0]);
hsl[0] += 0.5;
console.log(hslToRGB(hsl, [0, 0, 0]));
assert.deepEqual(hslToRGB(hsl, [0, 0, 0]), [0, 1, 1]);
```
**Out[5]=**
```text
[0,1,1]
```

### Possible Issues

Extended-range colors are outside the domain. The saturation is then not meaningful and can be infinite.

**In[6]:=**
```ts
console.log(rgbToHSL([2, 0, 0], [0, 0, 0]).join(' '));
console.log(rgbToHSL([4, 2, 1], [0, 0, 0]).join(' '));
assert.deepEqual(rgbToHSL([2, 0, 0], [0, 0, 0]), [0, Infinity, 1]);
assert.deepEqual(rgbToHSL([4, 2, 1], [0, 0, 0]), [1 / 18, -1, 2.5]);
```
**Out[6]=**
```text
0 Infinity 1
0.05555555555555555 -1 2.5
```

The result depends on the encoding of the input. Convert colors that you compare from the same space.

**In[7]:=**
```ts
const encoded = parseColorRGB('#808000');
const linear = srgbToLinearRGB(encoded, [0, 0, 0]);
console.log(rgbToHSL(encoded, [0, 0, 0])[2].toFixed(4));
console.log(rgbToHSL(linear, [0, 0, 0])[2].toFixed(4));
assert.equal(rgbToHSL(encoded, [0, 0, 0])[2].toFixed(4), "0.2510");
assert.equal(rgbToHSL(linear, [0, 0, 0])[2].toFixed(4), "0.1079");
```
**Out[7]=**
```text
0.2510
0.1079
```

## See Also

[`hslToRGB`](hslToRGB.md) · [`ColorHSL`](ColorHSL.md) · [`ColorRGB`](ColorRGB.md) · [`parseColorRGB`](parseColorRGB.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L477`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L477)

<!-- END GENERATED -->
