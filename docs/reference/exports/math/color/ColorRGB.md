[fourJS Reference](../../index.md) / [Color](index.md) / ColorRGB

# ColorRGB

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:79`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L79)

**Usage**

```ts
[red, green, blue]
```

`ColorRGB` is a mutable three-element tuple that holds straight (non-premultiplied) red, green and blue components, each nominally in 0 to 1.

## Import

```ts
import type { ColorRGB } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { ColorRGB } from 'fourJS/math';
import type { ColorRGB } from '@fourjs/math';
```

## Details

- The type is `[red: number, green: number, blue: number]`: a plain array, not a class. It exists only at compile time, so there is nothing to construct and nothing to import at run time.
- It is the tuple for colors that carry no opacity, such as light colors and `StandardMaterial.emissive`. Use `ColorRGBA` when the color needs an alpha.
- The range 0 to 1 is nominal. The type does not enforce it, and the transfer functions do not clamp, so a high-dynamic-range color such as `[4, 2, 1]` is a valid value.
- The tuple carries no color-space tag. The code that holds the value must know whether the components are sRGB-encoded (as `parseColorRGB` returns them) or linear-light (as materials and lights take them).
- In `color.ts`, the functions that produce a `ColorRGB` write into a tuple and return that same tuple. `srgbToLinearRGB`, `linearToSrgbRGB` and `hslToRGB` require `out`; `parseColorRGB` allocates a new tuple when `out` is omitted.

### TypeScript signatures

```ts
type ColorRGB = [red: number, green: number, blue: number];
```

## Examples

Additional imports for these examples

```ts
import { parseColorRGB, srgbToLinearRGB, linearToSrgbRGB, hslToRGB, srgbToLinearRGBA } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Parse a CSS color into a `ColorRGB`. The components are sRGB-encoded.

**In[1]:=**
```ts
const rgb = parseColorRGB('#ff8000');
console.log(rgb);
console.log(Array.isArray(rgb), rgb.length);
assert.deepEqual(rgb, [1, 128 / 255, 0]);
assert.equal(rgb.length, 3);
```
**Out[1]=**
```text
[1,0.5019607843137255,0]
true 3
```

Convert an authored color to linear-light in a tuple that the caller owns.

**In[2]:=**
```ts
const linear = [0, 0, 0];
srgbToLinearRGB(parseColorRGB('#808080'), linear);
console.log(linear.map((c) => c.toFixed(4)).join(' '));
assert.equal(linear.map((c) => c.toFixed(4)).join(' '), '0.2159 0.2159 0.2159');
```
**Out[2]=**
```text
0.2159 0.2159 0.2159
```

### Scope

Components outside 0 to 1 are valid and pass through a conversion without clamping.

**In[3]:=**
```ts
const emissive = [4, 2, 1];
const encoded = linearToSrgbRGB(emissive, [0, 0, 0]);
console.log(encoded.map((c) => c.toFixed(4)).join(' '));
assert.equal(encoded.map((c) => c.toFixed(4)).join(' '), '1.8248 1.3533 1.0000');
```
**Out[3]=**
```text
1.8248 1.3533 1.0000
```

### Properties and Relations

Each converting function returns the `out` tuple itself, so one array can serve a whole frame.

**In[4]:=**
```ts
const out = [0, 0, 0];
console.log(hslToRGB([0, 1, 0.5], out) === out, out);
console.log(srgbToLinearRGB([0, 1, 0], out) === out, out);
assert.equal(hslToRGB([0, 1, 0.5], out), out);
assert.deepEqual(out, [1, 0, 0]);
assert.equal(srgbToLinearRGB([0, 1, 0], out), out);
assert.deepEqual(out, [0, 1, 0]);
```
**Out[4]=**
```text
true [1,0,0]
true [0,1,0]
```

### Possible Issues

The tuple is mutable. When `source` and `out` are the same array, the conversion overwrites the authored value.

**In[5]:=**
```ts
const color = [0.5, 0.5, 0.5];
srgbToLinearRGB(color, color);
console.log(color.map((c) => c.toFixed(4)).join(' '));
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '0.2140 0.2140 0.2140');
```
**Out[5]=**
```text
0.2140 0.2140 0.2140
```

A `ColorRGB` has no alpha. If plain JavaScript passes one to an RGBA function, the alpha becomes `undefined`.

**In[6]:=**
```ts
const out = [0, 0, 0, 1];
srgbToLinearRGBA([1, 0, 0], out);
console.log(String(out[3]));
assert.equal(out[3], undefined);
```
**Out[6]=**
```text
undefined
```

## See Also

[`ColorRGBA`](ColorRGBA.md) · [`ColorHSL`](ColorHSL.md) · [`ColorSpace`](ColorSpace.md) · [`parseColorRGB`](parseColorRGB.md) · [`srgbToLinearRGB`](srgbToLinearRGB.md) · [`linearToSrgbRGB`](linearToSrgbRGB.md) · [`hslToRGB`](hslToRGB.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L79`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L79)

<!-- END GENERATED -->
