[fourJS Reference](../../index.md) / [Color](index.md) / ColorManagement

# ColorManagement

<!-- BEGIN GENERATED (api-docs-gen) -->

**Package:** [`@danielsimonjr/fourjs`](https://www.npmjs.com/package/@danielsimonjr/fourjs)

**Kind:** class · **Entry:** `./math` · **Source:** [`packages/math/src/color-management.ts:25`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color-management.ts#L25)

**Usage**

```ts
new ColorManagement(workingColorSpace = "linear")
```

`ColorManagement` is a self-contained registry of named RGB color spaces that converts colors in place between those spaces, and that keeps one linear working space.

## Import

```ts
import { ColorManagement } from '@danielsimonjr/fourjs/math';
```

### Other imports

```ts
import { ColorManagement } from 'fourJS/math';
import { ColorManagement } from '@fourjs/math';
```

## Details

- Each instance is a separate context: a call to `define`, or a change of `workingColorSpace` or `enabled`, affects only that instance.
- The built-in spaces are `linear` and `srgb-linear` (sRGB primaries, linear), `srgb`, `extended-srgb` (sRGB with the extended tone-mapping mode), `display-p3-linear`, `display-p3` and `rec2020-linear`. All use the white point `[0.3127, 0.329]`.
- `convert(color, from, to)` changes `color` in place and returns the same array. It decodes the source transfer, converts the primaries through XYZ when the two definitions do not share the same primaries and white-point arrays, and encodes the target transfer. It does not clamp, and it does not touch the alpha of a four-element color.
- `convert` returns the color without change when `enabled` is false, when either name is empty, or when both names are equal. In these cases it does not check that the names are registered.
- `colorSpaceToWorking(color, source)` and `workingToColorSpace(color, target)` call `convert` with the working space as the other end.
- The working space must have a linear transfer. The constructor and the `workingColorSpace` setter throw `RangeError: A working RGB space must have a linear transfer.` for one that does not. `define` throws the same error when it would replace the current working space with an encoded definition.
- `define(spaces)` adds or replaces named definitions. Each `RgbSpaceDefinition` gives the primaries, the white point, the transfer, and the row-major `toXYZ` and `fromXYZ` matrices, together with the luminance coefficients.
- `getMatrix(from, to, out)` writes the matrix between the linear forms of two spaces. It ignores the transfer functions. Each call allocates a temporary `Matrix3`, also when `out` is given, so keep the result instead of calling it for each color.
- `getSpace`, `getPrimaries`, `getTransfer`, `getToneMappingMode` and `getLuminanceCoefficients` read a definition. An unregistered name throws `RangeError: Unknown RGB color space: <name>`. `getTransfer("")` is the exception and returns `"linear"`.
- Lights and materials take linear sRGB values. If the working space has other primaries, convert to `"linear"` before you assign a color to them.

### TypeScript signatures

```ts
class ColorManagement
new ColorManagement(workingColorSpace?: string): ColorManagement
```

## Public Members

<a id="member-enabled"></a>
- `enabled: boolean` — Disables conversions within this context when false.
<a id="member-define"></a>
- `define(spaces: Readonly<Record<string, RgbSpaceDefinition>>): void` — Registers or replaces space definitions in this context.
<a id="member-getspace"></a>
- `getSpace(name: string): RgbSpaceDefinition` — Returns the colorimetry and optional output/unpack configuration of a registered space.
<a id="member-workingcolorspace"></a>
- `workingColorSpace: string` — Linear working space used by this context's input and output conversions.
<a id="member-getprimaries"></a>
- `getPrimaries(name: string): RgbSpaceDefinition["primaries"]` — Returns the xy chromaticities of the red, green and blue primaries.
<a id="member-gettransfer"></a>
- `getTransfer(name: string): "linear" | "srgb"` — Returns the registered transfer. Unspecified data has a linear transfer.
<a id="member-gettonemappingmode"></a>
- `getToneMappingMode(name: string): "standard" | "extended"` — Returns the output tone mapping configuration, defaulting to standard range.
<a id="member-getluminancecoefficients"></a>
- `getLuminanceCoefficients(name?: string): readonly [red: number, green: number, blue: number]` — Returns the working or requested space's luminance coefficients.
<a id="member-getmatrix"></a>
- `getMatrix(from: string, to: string, out?: Matrix3): Matrix3` — Supplies the linear-primary conversion matrix for a CPU or shader transformation.
<a id="member-convert"></a>
- `convert<T extends ColorRGB | ColorRGBA>(color: T, from: string, to: string): T` — Converts RGB in place, retaining alpha and extended values. Empty space labels leave data untouched.
<a id="member-colorspacetoworking"></a>
- `colorSpaceToWorking<T extends ColorRGB | ColorRGBA>(color: T, source: string): T` — Decodes an authored color into this context's working primaries.
<a id="member-workingtocolorspace"></a>
- `workingToColorSpace<T extends ColorRGB | ColorRGBA>(color: T, target: string): T` — Converts working RGB to the requested output encoding. Use "linear" for renderer inputs.

## Examples

Additional imports for these examples

```ts
import { ColorManagement, parseColorRGB, linearToSrgb, srgbToLinear } from '@danielsimonjr/fourjs/math';
import assert from 'node:assert/strict';
```

### Basic Examples

Decode an authored sRGB color into the default linear working space.

**In[1]:=**
```ts
const management = new ColorManagement();
const color = management.colorSpaceToWorking(parseColorRGB('#808080'), 'srgb');
console.log(management.workingColorSpace, color.map((c) => c.toFixed(4)).join(' '));
assert.equal(management.workingColorSpace, 'linear');
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '0.2159 0.2159 0.2159');
```
**Out[1]=**
```text
linear 0.2159 0.2159 0.2159
```

Convert a saturated Display P3 red to linear sRGB. The color is outside the sRGB gamut, so some components are outside 0 to 1.

**In[2]:=**
```ts
const management = new ColorManagement();
const color = management.convert([1, 0, 0], 'display-p3', 'linear');
console.log(color.map((c) => c.toFixed(4)).join(' '));
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '1.2249 -0.0421 -0.0196');
assert.ok(color.some((c) => c > 1) && color.some((c) => c < 0));
```
**Out[2]=**
```text
1.2249 -0.0421 -0.0196
```

### Scope

Use a wide-gamut working space, and convert to `"linear"` for renderer inputs.

**In[3]:=**
```ts
const management = new ColorManagement('display-p3-linear');
const working = management.colorSpaceToWorking([0, 1, 0], 'srgb');
console.log(working.map((c) => c.toFixed(4)).join(' '));
const forLight = management.workingToColorSpace(working, 'linear');
console.log(forLight.map((c) => Math.abs(c).toFixed(4)).join(' '));
assert.equal(management.colorSpaceToWorking([0, 1, 0], 'srgb').map((c) => c.toFixed(4)).join(' '), '0.1775 0.9668 0.0724');
[0, 1, 0].forEach((c, i) => assert.ok(Math.abs(forLight[i] - c) < 1e-4));
```
**Out[3]=**
```text
0.1775 0.9668 0.0724
0.0000 1.0000 0.0000
```

Read the definition of a space.

**In[4]:=**
```ts
const management = new ColorManagement();
console.log(management.getPrimaries('display-p3'));
console.log(management.getTransfer('display-p3'), management.getToneMappingMode('extended-srgb'));
console.log(management.getLuminanceCoefficients());
assert.deepEqual(management.getPrimaries('display-p3'), [0.68, 0.32, 0.265, 0.69, 0.15, 0.06]);
assert.equal(management.getTransfer('display-p3'), 'srgb');
assert.equal(management.getToneMappingMode('extended-srgb'), 'extended');
assert.deepEqual(management.getLuminanceCoefficients(), [0.2126, 0.7152, 0.0722]);
```
**Out[4]=**
```text
[0.68,0.32,0.265,0.69,0.15,0.06]
srgb extended
[0.2126,0.7152,0.0722]
```

Register a space under a new name, based on an existing definition.

**In[5]:=**
```ts
const management = new ColorManagement();
management.define({
  'rec2020-srgb-transfer': { ...management.getSpace('rec2020-linear'), transfer: 'srgb' },
});
const color = management.convert([0.5, 0.5, 0.5], 'rec2020-srgb-transfer', 'rec2020-linear');
console.log(color.map((c) => c.toFixed(4)).join(' '));
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '0.2140 0.2140 0.2140');
```
**Out[5]=**
```text
0.2140 0.2140 0.2140
```

### Properties and Relations

The conversion happens in place, and the alpha is kept.

**In[6]:=**
```ts
const management = new ColorManagement();
const color = [1, 0.5, 0, 0.25];
const result = management.convert(color, 'srgb', 'linear');
console.log(result === color, color.map((c) => c.toFixed(4)).join(' '));
assert.equal(result, color);
assert.equal(color.map((c) => c.toFixed(4)).join(' '), '1.0000 0.2140 0.0000 0.2500');
```
**Out[6]=**
```text
true 1.0000 0.2140 0.0000 0.2500
```

`getMatrix` gives the linear part of the conversion as a column-major `Matrix3`. White keeps its value, so each row has a sum of 1.

**In[7]:=**
```ts
const management = new ColorManagement();
const e = management.getMatrix('display-p3', 'linear').elements;
console.log([0, 1, 2].map((r) => (e[r] + e[r + 3] + e[r + 6]).toFixed(4)).join(' '));
[0, 1, 2].forEach((r) => assert.ok(Math.abs(e[r] + e[r + 3] + e[r + 6] - 1) < 1e-4));
```
**Out[7]=**
```text
1.0000 1.0000 1.0000
```

### Possible Issues

An encoded space cannot be the working space, and an unregistered name throws.

**In[8]:=**
```ts
const management = new ColorManagement();
for (const name of ['srgb', 'cmyk']) {
  try {
    management.workingColorSpace = name;
  } catch (e) {
    console.log(e.name + ': ' + e.message);
  }
}
console.log(management.workingColorSpace);
assert.throws(() => { management.workingColorSpace = 'srgb'; }, { name: 'RangeError', message: 'A working RGB space must have a linear transfer.' });
assert.throws(() => { management.workingColorSpace = 'cmyk'; }, { name: 'RangeError', message: 'Unknown RGB color space: cmyk' });
assert.equal(management.workingColorSpace, 'linear');
```
**Out[8]=**
```text
RangeError: A working RGB space must have a linear transfer.
RangeError: Unknown RGB color space: cmyk
linear
```

A disabled context, an empty name or two equal names leave the color unchanged and hide a wrong name.

**In[9]:=**
```ts
const management = new ColorManagement();
console.log(management.convert([0.5, 0.5, 0.5], 'no-such-space', 'no-such-space'));
console.log(management.convert([0.5, 0.5, 0.5], '', 'linear'));
management.enabled = false;
console.log(management.convert([0.5, 0.5, 0.5], 'no-such-space', 'linear'));
for (const [from, to] of [['no-such-space', 'no-such-space'], ['', 'linear'], ['no-such-space', 'linear']]) {
  assert.deepEqual(management.convert([0.5, 0.5, 0.5], from, to), [0.5, 0.5, 0.5]);
}
```
**Out[9]=**
```text
[0.5,0.5,0.5]
[0.5,0.5,0.5]
[0.5,0.5,0.5]
```

The transfer curves of `convert` are not identical to `srgbToLinear` and `linearToSrgb`. The constants are rounded, and negative components use only the linear segment instead of odd symmetry.

**In[10]:=**
```ts
const management = new ColorManagement();
const [encoded] = management.convert([0.25, 0, 0], 'linear', 'srgb');
console.log(encoded.toFixed(7), linearToSrgb(0.25).toFixed(7));
const [negative] = management.convert([-0.5, 0, 0], 'srgb', 'linear');
console.log(negative.toFixed(7), srgbToLinear(-0.5).toFixed(7));
assert.equal(encoded.toFixed(7), "0.5371042");
assert.equal(linearToSrgb(0.25).toFixed(7), "0.5370987");
assert.equal(negative.toFixed(7), "-0.0386997");
assert.equal(srgbToLinear(-0.5).toFixed(7), "-0.2140411");
```
**Out[10]=**
```text
0.5371042 0.5370987
-0.0386997 -0.2140411
```

## See Also

[`ColorSpace`](ColorSpace.md) · [`ColorRGB`](ColorRGB.md) · [`ColorRGBA`](ColorRGBA.md) · [`srgbToLinear`](srgbToLinear.md) · [`linearToSrgb`](linearToSrgb.md) · [`parseColor`](parseColor.md)

## Reference

- [Public API index](../../../API.md)
- [Color category index](index.md)
- [`@danielsimonjr/fourjs` on npm](https://www.npmjs.com/package/@danielsimonjr/fourjs)
- Source [`packages/math/src/color-management.ts#L25`](https://github.com/danielsimonjr/fourJS/blob/5a10cccfcb542edbc37c179c4cd1edc52a6f3977/packages/math/src/color-management.ts#L25)

<!-- END GENERATED -->
