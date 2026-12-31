[fourJS Reference](../../index.md) / [Color](index.md) / parseColorRGB

# parseColorRGB

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** function · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:668`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L668)

**Usage**

```ts
parseColorRGB(css, out?)
```

`parseColorRGB(css, out)` parses a CSS color string into three sRGB-encoded components, discards any alpha, writes the result to `out` (or to a new tuple), and returns that tuple.

## Import

```ts
import { parseColorRGB } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { parseColorRGB } from 'fourJS/math';
import { parseColorRGB } from '@fourjs/math';
```

## Details

- The function accepts exactly the strings that `parseColor` accepts, because it calls `parseColor` and copies the first three components.
- An alpha in the string is checked and then discarded. The color components are not multiplied by it.
- The result is sRGB-encoded. Convert it with `srgbToLinearRGB` before you give it to a light or an emissive material, because those take linear-light values.
- When `out` is given, the function writes to it, returns it and allocates no tuple. When `out` is omitted, it allocates a new array for each call, so two results never share storage.
- Components are not clamped to 0 to 1.
- An unsupported string throws the same `TypeError` as `parseColor`, and `out` keeps its values.

### TypeScript signatures

```ts
function parseColorRGB(css: string, out?: ColorRGB): ColorRGB
```

## Examples

Additional imports for these examples

```ts
import { parseColorRGB, parseColor, srgbToLinearRGB } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Parse a color name and a hexadecimal color.

**In[1]:=**
```ts
console.log(parseColorRGB('yellow'));
console.log(parseColorRGB('#0f0'));
assert.deepEqual(parseColorRGB('yellow'), [1, 1, 0]);
assert.deepEqual(parseColorRGB('#0f0'), [0, 1, 0]);
```
**Out[1]=**
```text
[1,1,0]
[0,1,0]
```

Prepare a light color: parse the authored value, then decode it to linear-light.

**In[2]:=**
```ts
const light = [0, 0, 0];
srgbToLinearRGB(parseColorRGB('#ffcc00'), light);
console.log(light.map((c) => c.toFixed(4)).join(' '));
assert.equal(light.map((c) => c.toFixed(4)).join(' '), '1.0000 0.6038 0.0000');
```
**Out[2]=**
```text
1.0000 0.6038 0.0000
```

### Scope

Write into an existing tuple.

**In[3]:=**
```ts
const out = [0, 0, 0];
console.log(parseColorRGB('hsl(240 100% 50%)', out) === out, out);
assert.equal(parseColorRGB('hsl(240 100% 50%)', out), out);
assert.deepEqual(out, [0, 0, 1]);
```
**Out[3]=**
```text
true [0,0,1]
```

### Properties and Relations

The result is the first three components of `parseColor`.

**In[4]:=**
```ts
const css = 'rebeccapurple';
console.log(parseColorRGB(css).join() === parseColor(css).slice(0, 3).join());
assert.deepEqual(parseColorRGB(css), parseColor(css).slice(0, 3));
```
**Out[4]=**
```text
true
```

Each call without `out` returns a new array.

**In[5]:=**
```ts
const a = parseColorRGB('red');
const b = parseColorRGB('blue');
console.log(a, b, a === b);
assert.deepEqual(a, [1, 0, 0]);
assert.deepEqual(b, [0, 0, 1]);
assert.notEqual(a, b);
```
**Out[5]=**
```text
[1,0,0] [0,0,1] false
```

### Possible Issues

The alpha is discarded, not applied. The `transparent` keyword becomes black, but a fully transparent red and a half-transparent red both stay full red.

**In[6]:=**
```ts
console.log(parseColorRGB('transparent'));
console.log(parseColorRGB('rgba(255, 0, 0, 0)'));
console.log(parseColorRGB('rgba(255, 0, 0, 0.5)'));
assert.deepEqual(parseColorRGB('transparent'), [0, 0, 0]);
for (const css of ['rgba(255, 0, 0, 0)', 'rgba(255, 0, 0, 0.5)']) assert.deepEqual(parseColorRGB(css), [1, 0, 0]);
```
**Out[6]=**
```text
[0,0,0]
[1,0,0]
[1,0,0]
```

As in `parseColor`, an `rgb()` string without its blue component is not rejected when it has an alpha. The alpha is read as blue.

**In[7]:=**
```ts
console.log(parseColorRGB('rgb(255 0 / 50%)'));
assert.deepEqual(parseColorRGB('rgb(255 0 / 50%)'), [1, 0, 0.5]);
```
**Out[7]=**
```text
[1,0,0.5]
```

A malformed alpha still throws, although a valid one is discarded.

**In[8]:=**
```ts
try {
  parseColorRGB('rgb(255 0 0 / half)');
} catch (e) {
  console.log(e.name + ': ' + e.message);
}
assert.throws(() => parseColorRGB('rgb(255 0 0 / half)'), { name: 'TypeError' });
```
**Out[8]=**
```text
TypeError: Unrecognized color string "rgb(255 0 0 / half)". Use hex, rgb(), rgba(), hsl(), hsla(), transparent or a CSS color name (§60a, §85).
```

## See Also

[`parseColor`](parseColor.md) · [`srgbToLinearRGB`](srgbToLinearRGB.md) · [`ColorRGB`](ColorRGB.md) · [`hslToRGB`](hslToRGB.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L668`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L668)

<!-- END GENERATED -->
