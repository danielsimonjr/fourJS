[fourJS Reference](../../index.md) / [Color](index.md) / parseColor

# parseColor

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:540`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L540)

**Usage**

```ts
parseColor(css, out?)
```

`parseColor(css, out)` parses a CSS color string into sRGB-encoded red, green, blue and alpha components, writes them to `out` (or to a new tuple), and returns that tuple.

## Import

```ts
import { parseColor } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { parseColor } from 'fourJS/math';
import { parseColor } from '@fourjs/math';
```

## Details

- The result is sRGB-encoded. Convert it with `srgbToLinearRGBA` before you give it to a material or a light, because those take linear-light values.
- Hexadecimal forms are `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa`. The digits are case-insensitive, and an omitted alpha is 1.
- `rgb()` and `rgba()` are equivalent. Each of the three color components is a number on the scale 0 to 255 or a percentage, and the optional alpha is a number on the scale 0 to 1 or a percentage. Separate the arguments with commas, or with spaces and a `/` before the alpha.
- `hsl()` and `hsla()` are equivalent. The hue is a number of degrees or an angle in `deg`, `grad`, `rad` or `turn`, and it wraps to one full turn. The saturation and the lightness must be percentages.
- The CSS color names and `transparent` are case-insensitive. `transparent` gives `[0, 0, 0, 0]`. White space around the string is ignored.
- Components are not clamped: `rgb(300 0 0)` gives a red component above 1. Numbers in exponent form, such as `1e2`, are not accepted.
- When `out` is given, the function writes to it and returns it. When `out` is omitted, the function allocates a new array.
- A string that the parser rejects throws a `TypeError` that quotes the string. This includes `currentcolor`, other color functions, and the empty string. The check comes before the first write, so a rejected string leaves `out` unchanged.
- **Param:** css - The colour string.
- **Param:** out - Optional destination, returned when given. Parsing is setup-time
work, so this is optional where the transfer functions' out-parameters are
required; it exists for a loader filling an array it already owns.

### TypeScript signatures

```ts
function parseColor(css: string, out?: ColorRGBA): ColorRGBA
```

## Examples

Additional imports for these examples

```ts
import { parseColor, parseColorRGB, srgbToLinearRGBA } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Parse a hexadecimal color, a color function and a color name.

**In[1]:=**
```ts
console.log(parseColor('#ff0000'));
console.log(parseColor('rgb(0, 255, 0)'));
console.log(parseColor('blue'));
assert.deepEqual(parseColor('#ff0000'), [1, 0, 0, 1]);
assert.deepEqual(parseColor('rgb(0, 255, 0)'), [0, 1, 0, 1]);
assert.deepEqual(parseColor('blue'), [0, 0, 1, 1]);
```
**Out[1]=**
```text
[1,0,0,1]
[0,1,0,1]
[0,0,1,1]
```

Give an alpha as a fourth argument.

**In[2]:=**
```ts
console.log(parseColor('rgba(255, 0, 0, 0.5)'));
console.log(parseColor('rgb(255 0 0 / 50%)'));
for (const css of ['rgba(255, 0, 0, 0.5)', 'rgb(255 0 0 / 50%)']) assert.deepEqual(parseColor(css), [1, 0, 0, 0.5]);
```
**Out[2]=**
```text
[1,0,0,0.5]
[1,0,0,0.5]
```

### Scope

The four hexadecimal forms. A short digit stands for a repeated digit.

**In[3]:=**
```ts
for (const css of ['#f00', '#f008', '#FF0000', '#ff000088']) {
  console.log(css, parseColor(css));
}
assert.deepEqual(parseColor('#f00'), [1, 0, 0, 1]);
assert.deepEqual(parseColor('#f008'), [1, 0, 0, 8 / 15]);
assert.deepEqual(parseColor('#FF0000'), [1, 0, 0, 1]);
assert.deepEqual(parseColor('#ff000088'), [1, 0, 0, 0x88 / 255]);
```
**Out[3]=**
```text
#f00 [1,0,0,1]
#f008 [1,0,0,0.5333333333333333]
#FF0000 [1,0,0,1]
#ff000088 [1,0,0,0.5333333333333333]
```

HSL colors, with the hue in each accepted unit.

**In[4]:=**
```ts
for (const css of ['hsl(180 100% 50%)', 'hsl(180deg, 100%, 50%)', 'hsl(200grad 100% 50%)', 'hsl(0.5turn 100% 50% / 25%)']) {
  console.log(css, parseColor(css));
}
for (const css of ['hsl(180 100% 50%)', 'hsl(180deg, 100%, 50%)', 'hsl(200grad 100% 50%)']) assert.deepEqual(parseColor(css), [0, 1, 1, 1]);
assert.deepEqual(parseColor('hsl(0.5turn 100% 50% / 25%)'), [0, 1, 1, 0.25]);
```
**Out[4]=**
```text
hsl(180 100% 50%) [0,1,1,1]
hsl(180deg, 100%, 50%) [0,1,1,1]
hsl(200grad 100% 50%) [0,1,1,1]
hsl(0.5turn 100% 50% / 25%) [0,1,1,0.25]
```

Write into an existing tuple.

**In[5]:=**
```ts
const out = [9, 9, 9, 9];
console.log(parseColor('transparent', out) === out, out);
assert.equal(parseColor('transparent', out), out);
assert.deepEqual(out, [0, 0, 0, 0]);
```
**Out[5]=**
```text
true [0,0,0,0]
```

### Properties and Relations

Convert the parsed color to linear-light before you use it as a material or light color.

**In[6]:=**
```ts
const authored = parseColor('#808080');
const working = srgbToLinearRGBA(authored, [0, 0, 0, 1]);
console.log(authored[0].toFixed(4), working[0].toFixed(4), working[3]);
assert.equal(authored[0].toFixed(4), "0.5020");
assert.equal(working[0].toFixed(4), "0.2159");
assert.equal(working[3], 1);
```
**Out[6]=**
```text
0.5020 0.2159 1
```

`parseColorRGB` gives the same three color components without the alpha.

**In[7]:=**
```ts
console.log(parseColor('orange').slice(0, 3).join() === parseColorRGB('orange').join());
assert.deepEqual(parseColor('orange').slice(0, 3), parseColorRGB('orange'));
```
**Out[7]=**
```text
true
```

### Possible Issues

Components are not clamped to 0 to 1. This includes HSL colors with a saturation above 100%.

**In[8]:=**
```ts
console.log(parseColor('rgb(510 0 0)'));
console.log(parseColor('hsl(0 200% 50%)'));
assert.deepEqual(parseColor('rgb(510 0 0)'), [2, 0, 0, 1]);
assert.deepEqual(parseColor('hsl(0 200% 50%)'), [1.5, -0.5, -0.5, 1]);
```
**Out[8]=**
```text
[2,0,0,1]
[1.5,-0.5,-0.5,1]
```

An unsupported string throws a `TypeError`, and `out` keeps its values.

**In[9]:=**
```ts
const out = [1, 2, 3, 4];
for (const css of ['#12345', 'currentcolor', 'rgb(1e2 0 0)']) {
  try {
    parseColor(css, out);
  } catch (e) {
    console.log(e.name + ': ' + e.message);
  }
}
console.log(out);
for (const css of ['#12345', 'currentcolor', 'rgb(1e2 0 0)', '']) assert.throws(() => parseColor(css, out), { name: 'TypeError' });
assert.deepEqual(out, [1, 2, 3, 4]);
```
**Out[9]=**
```text
TypeError: Unrecognized color string "#12345". Use hex, rgb(), rgba(), hsl(), hsla(), transparent or a CSS color name (§60a, §85).
TypeError: Unrecognized color string "currentcolor". Use hex, rgb(), rgba(), hsl(), hsla(), transparent or a CSS color name (§60a, §85).
TypeError: Unrecognized color string "rgb(1e2 0 0)". Use hex, rgb(), rgba(), hsl(), hsla(), transparent or a CSS color name (§60a, §85).
[1,2,3,4]
```

The `rgb()` path does not check the position of the slash. If the blue component is missing, the alpha is read as blue and the color becomes opaque. The slash before the alpha can also be missing. The `hsl()` path rejects both mistakes.

**In[10]:=**
```ts
console.log(parseColor('rgb(255 0 / 50%)'));
console.log(parseColor('rgb(255 0 0 50%)'));
for (const css of ['hsl(0 100% / 50%)', 'hsl(0 100% 50% 50%)']) {
  try {
    parseColor(css);
  } catch (e) {
    console.log(e.name, css);
  }
}
assert.deepEqual(parseColor('rgb(255 0 / 50%)'), [1, 0, 0.5, 1]);
assert.deepEqual(parseColor('rgb(255 0 0 50%)'), [1, 0, 0, 0.5]);
for (const css of ['hsl(0 100% / 50%)', 'hsl(0 100% 50% 50%)']) assert.throws(() => parseColor(css), { name: 'TypeError' });
```
**Out[10]=**
```text
[1,0,0.5,1]
[1,0,0,0.5]
TypeError hsl(0 100% / 50%)
TypeError hsl(0 100% 50% 50%)
```

## See Also

[`parseColorRGB`](parseColorRGB.md) · [`srgbToLinearRGBA`](srgbToLinearRGBA.md) · [`ColorRGBA`](ColorRGBA.md) · [`hslToRGB`](hslToRGB.md) · [`ColorManagement`](ColorManagement.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L540`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L540)

<!-- END GENERATED -->
