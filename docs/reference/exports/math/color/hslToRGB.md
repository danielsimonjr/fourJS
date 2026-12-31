[fourJS Reference](../../index.md) / [Color](index.md) / hslToRGB

# hslToRGB

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:463`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L463)

**Usage**

```ts
hslToRGB(hsl, out)
```

`hslToRGB([h, s, l], out)` converts a hue in turns, a saturation and a lightness to red, green and blue components, writes them to `out`, and returns `out`.

## Import

```ts
import { hslToRGB } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { hslToRGB } from 'fourJS/math';
import { hslToRGB } from '@fourjs/math';
```

## Details

- The hue is in turns: 0 is red, 1/3 is green and 2/3 is blue. The function wraps the hue to one turn, so negative values and values above 1 are valid.
- The saturation and the lightness are clamped to 0 to 1. The resulting components are therefore in 0 to 1, apart from rounding error.
- No color-space conversion takes place. The RGB result is in the same space, encoded or linear, in which the HSL value was chosen.
- `out` is required. The function allocates no result array and returns the same `out`. It reads `hsl` before the first write, so `hsl` and `out` can be the same array.
- The function does not throw for non-finite input. An infinite hue, or a `NaN` in any component, gives `NaN` results. An infinite saturation or lightness is clamped like any other out-of-range value.

### TypeScript signatures

```ts
function hslToRGB([h, s, l]: Readonly<ColorHSL>, out: ColorRGB): ColorRGB
```

## Examples

Additional imports for these examples

```ts
import { hslToRGB, rgbToHSL, parseColor } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Convert the three primary hues.

**In[1]:=**
```ts
for (const hue of [0, 1 / 3, 2 / 3]) {
  console.log(hslToRGB([hue, 1, 0.5], [0, 0, 0]));
}
[[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((rgb, i) => assert.deepEqual(hslToRGB([i / 3, 1, 0.5], [0, 0, 0]), rgb));
```
**Out[1]=**
```text
[1,0,0]
[0,1,0]
[0,0,1]
```

Lightness moves a color between black and white.

**In[2]:=**
```ts
for (const lightness of [0, 0.25, 0.5, 0.75, 1]) {
  console.log(lightness, hslToRGB([0, 1, lightness], [0, 0, 0]));
}
const ramp = [[0, 0, 0], [0.5, 0, 0], [1, 0, 0], [1, 0.5, 0.5], [1, 1, 1]];
[0, 0.25, 0.5, 0.75, 1].forEach((lightness, i) => assert.deepEqual(hslToRGB([0, 1, lightness], [0, 0, 0]), ramp[i]));
```
**Out[2]=**
```text
0 [0,0,0]
0.25 [0.5,0,0]
0.5 [1,0,0]
0.75 [1,0.5,0.5]
1 [1,1,1]
```

### Scope

The hue wraps: these three values describe the same color.

**In[3]:=**
```ts
for (const hue of [0.5, 1.5, -0.5]) {
  console.log(hue, hslToRGB([hue, 1, 0.5], [0, 0, 0]));
}
for (const hue of [0.5, 1.5, -0.5]) assert.deepEqual(hslToRGB([hue, 1, 0.5], [0, 0, 0]), [0, 1, 1]);
```
**Out[3]=**
```text
0.5 [0,1,1]
1.5 [0,1,1]
-0.5 [0,1,1]
```

Convert in place.

**In[4]:=**
```ts
const color = [0.5, 1, 0.25];
console.log(hslToRGB(color, color) === color, color);
assert.deepEqual(color, [0, 0.5, 0.5]);
```
**Out[4]=**
```text
true [0,0.5,0.5]
```

### Properties and Relations

`rgbToHSL` is the inverse for a color that has a hue.

**In[5]:=**
```ts
const hsl = [0.6, 0.5, 0.4];
const back = rgbToHSL(hslToRGB(hsl, [0, 0, 0]), [0, 0, 0]);
console.log(back.map((c) => c.toFixed(6)).join(' '));
[0.6, 0.5, 0.4].forEach((c, i) => assert.ok(Math.abs(back[i] - c) < 1e-6));
```
**Out[5]=**
```text
0.600000 0.500000 0.400000
```

`parseColor` uses degrees and percentages for the same model.

**In[6]:=**
```ts
const parsed = parseColor('hsl(90 100% 25%)').slice(0, 3);
const direct = hslToRGB([90 / 360, 1, 0.25], [0, 0, 0]);
console.log(parsed, direct);
assert.deepEqual(parsed, [0.25, 0.5, 0]);
assert.deepEqual(direct, [0.25, 0.5, 0]);
```
**Out[6]=**
```text
[0.25,0.5,0] [0.25,0.5,0]
```

### Possible Issues

The hue is not in degrees. A whole number wraps to 0, which is red.

**In[7]:=**
```ts
console.log(hslToRGB([120, 1, 0.5], [0, 0, 0]));
console.log(hslToRGB([120 / 360, 1, 0.5], [0, 0, 0]));
assert.deepEqual(hslToRGB([120, 1, 0.5], [0, 0, 0]), [1, 0, 0]);
assert.deepEqual(hslToRGB([120 / 360, 1, 0.5], [0, 0, 0]), [0, 1, 0]);
```
**Out[7]=**
```text
[1,0,0]
[0,1,0]
```

An infinite hue has no position on the circle and gives `NaN`, but an infinite saturation is clamped to 1.

**In[8]:=**
```ts
console.log(hslToRGB([Infinity, 1, 0.5], [0, 0, 0]).join(' '));
console.log(hslToRGB([0, Infinity, 0.5], [0, 0, 0]).join(' '));
assert.deepEqual(hslToRGB([Infinity, 1, 0.5], [0, 0, 0]), [NaN, NaN, NaN]);
assert.deepEqual(hslToRGB([0, Infinity, 0.5], [0, 0, 0]), [1, 0, 0]);
```
**Out[8]=**
```text
NaN NaN NaN
1 0 0
```

Out-of-range saturation is clamped here, but `parseColor` does not clamp it.

**In[9]:=**
```ts
console.log(hslToRGB([0, 2, 0.5], [0, 0, 0]));
console.log(parseColor('hsl(0 200% 50%)').slice(0, 3));
assert.deepEqual(hslToRGB([0, 2, 0.5], [0, 0, 0]), [1, 0, 0]);
assert.deepEqual(parseColor('hsl(0 200% 50%)').slice(0, 3), [1.5, -0.5, -0.5]);
```
**Out[9]=**
```text
[1,0,0]
[1.5,-0.5,-0.5]
```

## See Also

[`rgbToHSL`](rgbToHSL.md) · [`ColorHSL`](ColorHSL.md) · [`ColorRGB`](ColorRGB.md) · [`parseColor`](parseColor.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L463`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color.ts#L463)

<!-- END GENERATED -->
