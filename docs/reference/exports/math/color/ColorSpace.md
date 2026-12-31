[fourJS Reference](../../index.md) / [Color](index.md) / ColorSpace

# ColorSpace

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** type · **Entry:** `./math` · **Source:** [`packages/math/src/color.ts:114`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L114)

**Usage**

```ts
"srgb" | "linear"
```

`ColorSpace` is the string union that states how the values of a resource, such as a texture or a render target, are encoded: `"srgb"` or `"linear"`.

## Import

```ts
import type { ColorSpace } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import type { ColorSpace } from 'fourJS/math';
import type { ColorSpace } from '@fourjs/math';
```

## Details

- `"linear"` states that the values are already in the linear-light working space. They are sampled or written as they are.
- `"srgb"` states that the values are sRGB-encoded. A backend decodes them to linear on sample, and an output transform encodes into them on write.
- The tag belongs to resources only: textures and render targets. Material, light and vertex colors are linear working-space values by definition and carry no tag.
- The type exists only at compile time. No function in `color.ts` takes a `ColorSpace` argument: the direction of a conversion is in the function name (`srgbToLinear`, `linearToSrgb`).
- `ColorManagement` uses open string names for its spaces, not this type. Its built-in names include `"srgb"` and `"linear"`, together with Display P3 and Rec. 2020 names that `ColorSpace` does not include.

### TypeScript signatures

```ts
type ColorSpace = "srgb" | "linear";
```

## Examples

Additional imports for these examples

```ts
import { ColorManagement, srgbToLinear, linearToSrgb } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Select the decode step from the tag of a resource.

**In[1]:=**
```ts
const sample = (value, colorSpace) =>
  colorSpace === 'srgb' ? srgbToLinear(value) : value;
console.log(sample(0.5, 'srgb').toFixed(4));
console.log(sample(0.5, 'linear').toFixed(4));
assert.equal(sample(0.5, 'srgb').toFixed(4), '0.2140');
assert.equal(sample(0.5, 'linear'), 0.5);
```
**Out[1]=**
```text
0.2140
0.5000
```

### Scope

Select the encode step when a linear result is written to a tagged target.

**In[2]:=**
```ts
const write = (value, colorSpace) =>
  colorSpace === 'srgb' ? linearToSrgb(value) : value;
for (const colorSpace of ['srgb', 'linear']) {
  console.log(colorSpace, write(0.25, colorSpace).toFixed(4));
}
assert.equal(write(0.25, 'srgb').toFixed(4), '0.5371');
assert.equal(write(0.25, 'linear'), 0.25);
```
**Out[2]=**
```text
srgb 0.5371
linear 0.2500
```

### Properties and Relations

Both names are also registered spaces of `ColorManagement`, with the matching transfer function.

**In[3]:=**
```ts
const management = new ColorManagement();
console.log(management.getTransfer('srgb'), management.getTransfer('linear'));
assert.equal(management.getTransfer('srgb'), 'srgb');
assert.equal(management.getTransfer('linear'), 'linear');
```
**Out[3]=**
```text
srgb linear
```

### Possible Issues

The tag does not convert anything. The same stored value means two different light intensities under the two tags.

**In[4]:=**
```ts
const stored = 0.5;
const asSrgb = srgbToLinear(stored);
const asLinear = stored;
console.log((asLinear / asSrgb).toFixed(2));
assert.equal((asLinear / asSrgb).toFixed(2), "2.34");
```
**Out[4]=**
```text
2.34
```

The names of `ColorManagement` spaces are not all `ColorSpace` values. A wide-gamut name is valid there but not in this union.

**In[5]:=**
```ts
const colorSpaces = ['srgb', 'linear'];
const management = new ColorManagement();
console.log(management.getTransfer('display-p3'), colorSpaces.includes('display-p3'));
assert.equal(management.getTransfer('display-p3'), 'srgb');
assert.equal(colorSpaces.includes('display-p3'), false);
```
**Out[5]=**
```text
srgb false
```

## See Also

[`ColorManagement`](ColorManagement.md) · [`ColorRGB`](ColorRGB.md) · [`ColorRGBA`](ColorRGBA.md) · [`srgbToLinear`](srgbToLinear.md) · [`linearToSrgb`](linearToSrgb.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color.ts#L114`](https://github.com/danielsimonjr/fourJS/blob/22150fc9898cd8e1ea531991053ce2c8adfe10a4/packages/math/src/color.ts#L114)

<!-- END GENERATED -->
