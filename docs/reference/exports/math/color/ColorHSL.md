[fourJS Reference](../../index.md) / [Color](index.md) / ColorHSL

# ColorHSL

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:448`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L448)

**Usage**

```ts
[hue, saturation, lightness]
```

`ColorHSL` is a mutable three-element tuple that holds a hue in turns, and a saturation and a lightness in 0 to 1.

## Import

```ts
import type { ColorHSL } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { ColorHSL } from 'fourJS/math';
import type { ColorHSL } from '@fourjs/math';
```

## Details

- The type is `[hue: number, saturation: number, lightness: number]`. It exists only at compile time.
- Hue is measured in turns, not in degrees and not in radians: 0 is red, 1/3 is green, 2/3 is blue, and 1 is red again.
- `hslToRGB` reads this tuple. It wraps the hue to one turn and clamps the saturation and the lightness to 0 to 1.
- `rgbToHSL` writes this tuple. It returns a hue in the range 0 to 1, and a hue of 0 for a gray.
- HSL is a rearrangement of the RGB components, not a color space of its own. The result is sRGB-encoded or linear-light according to the RGB values it came from.

### TypeScript signatures

```ts
type ColorHSL = [hue: number, saturation: number, lightness: number];
```

## Examples

Additional imports for these examples

```ts
import { hslToRGB, rgbToHSL, parseColorRGB } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Convert a hue of one third of a turn, at full saturation, to RGB.

**In[1]:=**
```ts
const green = [1 / 3, 1, 0.5];
console.log(hslToRGB(green, [0, 0, 0]));
assert.deepEqual(hslToRGB(green, [0, 0, 0]), [0, 1, 0]);
```
**Out[1]=**
```text
[0,1,0]
```

Read the hue, saturation and lightness of a named color.

**In[2]:=**
```ts
const hsl = rgbToHSL(parseColorRGB('blue'), [0, 0, 0]);
console.log(hsl.map((c) => c.toFixed(4)).join(' '));
assert.equal(hsl.map((c) => c.toFixed(4)).join(' '), '0.6667 1.0000 0.5000');
```
**Out[2]=**
```text
0.6667 1.0000 0.5000
```

### Scope

Convert a hue in degrees or in radians to turns before you store it.

**In[3]:=**
```ts
const degrees = 240;
const radians = Math.PI;
console.log(hslToRGB([degrees / 360, 1, 0.5], [0, 0, 0]).map((c) => c.toFixed(3)).join(' '));
console.log(hslToRGB([radians / (2 * Math.PI), 1, 0.5], [0, 0, 0]).map((c) => c.toFixed(3)).join(' '));
const close = (actual, expected) => expected.forEach((c, i) => assert.ok(Math.abs(actual[i] - c) < 1e-6));
close(hslToRGB([degrees / 360, 1, 0.5], [0, 0, 0]), [0, 0, 1]);
close(hslToRGB([radians / (2 * Math.PI), 1, 0.5], [0, 0, 0]), [0, 1, 1]);
```
**Out[3]=**
```text
0.000 0.000 1.000
0.000 1.000 1.000
```

### Properties and Relations

Hue is periodic: a whole number of turns does not change the color.

**In[4]:=**
```ts
const a = hslToRGB([0.25, 1, 0.5], [0, 0, 0]);
const b = hslToRGB([1.25, 1, 0.5], [0, 0, 0]);
const c = hslToRGB([-0.75, 1, 0.5], [0, 0, 0]);
console.log(a, b, c);
for (const rgb of [a, b, c]) assert.deepEqual(rgb, [0.5, 1, 0]);
```
**Out[4]=**
```text
[0.5,1,0] [0.5,1,0] [0.5,1,0]
```

### Possible Issues

A hue in degrees is read as a count of turns. A whole number of degrees therefore always gives red.

**In[5]:=**
```ts
console.log(hslToRGB([120, 1, 0.5], [0, 0, 0]));
console.log(hslToRGB([240, 1, 0.5], [0, 0, 0]));
for (const degrees of [120, 240]) assert.deepEqual(hslToRGB([degrees, 1, 0.5], [0, 0, 0]), [1, 0, 0]);
```
**Out[5]=**
```text
[1,0,0]
[1,0,0]
```

A gray has no hue. A round trip through RGB replaces the authored hue with 0.

**In[6]:=**
```ts
const authored = [0.7, 0, 0.5];
const rgb = hslToRGB(authored, [0, 0, 0]);
console.log(rgbToHSL(rgb, [0, 0, 0]));
assert.deepEqual(rgbToHSL(rgb, [0, 0, 0]), [0, 0, 0.5]);
```
**Out[6]=**
```text
[0,0,0.5]
```

## See Also

[`hslToRGB`](hslToRGB.md) · [`rgbToHSL`](rgbToHSL.md) · [`ColorRGB`](ColorRGB.md) · [`parseColor`](parseColor.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L448`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L448)

<!-- END GENERATED -->
