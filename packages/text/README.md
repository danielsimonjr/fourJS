# @fourjs/text

Lay out text in [fourJS](../../README.md) with the built-in bitmap font or
a [distance-field atlas](#single-channel-signed-distance-text). For scripts
that need shaping, see [the optional engines](#optional-shaping-rfc-0008).

Import layout tools from `fourJS/text` and the scene node from `fourJS/text/node`.
The [UI example](../../examples/ui-demo/main.ts) shows how to render labels.
See [specification §56](../../docs/SPECIFICATION.md) for text conventions.

## What's here

- **`BUILTIN_FONT` / `createBitmapFont`** — a dependency-free 6×12 monospace bitmap face covering the 95 printable ASCII glyphs, pixels in source (`BitmapFont`, `BitmapGlyph`, `glyphFor`, `glyphPixel`, `glyphToAscii`).
- **`buildGlyphAtlas`** — the face packed into one RGBA8 buffer plus a uv table (`GlyphAtlas`, `GlyphAtlasEntry`).
- **`layoutText`** — a string laid out against an atlas as world-space quads (`TextLayout`, `TextQuad`; baseline-left origin, +Y up).

## Single-channel signed-distance text

A `Text` node can use an application-prepared signed-distance field or a bitmap
atlas. For distances measured in atlas texels, use a positive value inside each
glyph, zero on the contour and a negative value outside. Supply one finite
value per texel, row zero at the bottom. Match the field to your layout's glyph
IDs, advances and UV rectangles, with space around its ink for interpolation.

```ts
import { Text } from "fourJS/text/node";
import { SdfTextMaterial } from "fourJS/text/sdf";
import { Texture } from "fourJS/render";
import { registerNodeMaterialPipeline } from "fourJS/render-webgl";
import { registerWebgpuNodeMaterialPipeline } from "fourJS/render-webgpu";
import { createSdfGlyphAtlas, type GlyphAtlas } from "fourJS/text";

function createDistanceLabel(layout: GlyphAtlas, signedTexels: Float32Array) {
  const atlas = createSdfGlyphAtlas(layout, signedTexels, 4);
  const texture = new Texture({ ...atlas, filter: "linear" });
  const ink = new SdfTextMaterial(texture, { color: [1, 1, 1, 0.8] });
  return new Text(atlas, ink, { text: "Elevation", size: 0.25 });
}

// Register the graph pipeline for each renderer used by the application.
registerNodeMaterialPipeline();
registerWebgpuNodeMaterialPipeline();
```

A range of 4 encodes −4 through +4 atlas texels across 8-bit alpha. Values
outside that range saturate. The fragment shader reconstructs edge coverage
from the change in distance across a screen pixel. Ink uses source-over
compositing, including destination alpha. Share the texture and material among
labels, and dispose them when their owner finishes. The default bitmap path
continues to use `buildGlyphAtlas()` and an `UnlitMaterial`.

Shaped `layoutText` with omitted `direction` runs UAX #9 paragraph bidi
when `@fourjs/text/native` is loaded or `paragraphBidi` is passed. With
neither hook the `ShapeQuery` is given to the engine unchanged.

### Font-to-distance-field atlases

`createOpenTypeMsdfAtlas(bytes, options)` from `fourJS/text/opentype` closes the
gap between the two sections above: it rasterizes a TrueType or OpenType/CFF
font into the multi-channel atlas `createMsdfGlyphAtlas` encodes, so the
application passes font bytes instead of a distance field. Pass the result's
`channels: "rgb"` material the `SdfTextMaterial` MSDF path draws.

```ts
import { createOpenTypeMsdfAtlas } from "fourJS/text/opentype";
import { Text } from "fourJS/text/node";
import { SdfTextMaterial } from "fourJS/text/sdf";
import { Texture } from "fourJS/render";

const atlas = createOpenTypeMsdfAtlas(fontBytes, {
  characters: "Elevation 42",
  pixelsPerEm: 32,
  distanceRange: 4,
});
const texture = new Texture({
  ...atlas,
  filter: "linear",
  colorSpace: "linear",
});
const ink = new SdfTextMaterial(texture, { channels: "rgb" });
const label = new Text(atlas, ink, { text: "Elevation 42", size: 0.5 });
```

Each packed glyph's outline flattens to fixed-count polylines and every texel
centre of its cell stores the exact signed distance to that outline distributed
over the three channels, whose median reconstructs the exact field — corners
the renderer samples stay corners. Cells sit on a power-of-two grid, bottom row
first (§7a); a glyph's baseline sits `descent` texels above its cell floor and
keeps its pen-relative bearings, because `layoutText` quads sample the whole
cell. The atlas packs one filled fallback box after the requested characters,
drawn for every character the font does not map (§56's visible-missing-glyph
rule); a mapped glyph without an outline (the space) packs as a blank cell that
advances the pen, and is keyed in `glyphsById` by its font glyph index for
shaped runs.

Font bytes are untrusted input (§96): the shared `maximumFontBytes` limit
(default 16 MiB) fires with the existing `FourError`
`UNTRUSTED_INPUT_REJECTED`, a bounded SFNT directory walk refuses truncated
headers, oversized table counts and tables lying outside the file, and anything
the font reader refuses inside a table surfaces as the same code. Application-side
options (`pixelsPerEm`, `distanceRange`, `padding`, character count, atlas side
and area) are validated and refused with `RangeError` before any allocation.
The builder refuses more than 2^23 flattened segments. Before allocating the
field it also checks the total segment count for the requested glyphs times
the texels in one cell. The inclusive `maximumFieldWork` default is 2^34.
Skipping distant segments during rasterization leaves this charge unchanged.

For uploaded fonts, generate off the UI thread and set `maximumFieldWork`
to 2^28 or less after measuring on the target device. This is a per-atlas
work budget. Even a small font can require seconds of work. On a budget
`RangeError`, reduce the character set or density and bound retries and pages.
The [atlas measurements](../../benchmarks/text-atlas.md) explain the compatibility
cost of lowering the default. For example, 512 mapped Noto Sans Arabic characters
at the default density cost 450,275,532 pairs, above 2^28.

TTC, WOFF and WOFF2 need application-side conversion, as in the shaping entry
point. `openTypeGlyphOutline(bytes, char)` reads one character's raw outline
commands back for oracles and diagnostics.

The font reader is TypeScript and supports these tables:

- `glyf` outlines, including composite glyphs placed by offset or by point.
- `CFF ` outlines, name-keyed and CID-keyed.
- `CFF2` outlines and variable `glyf` fonts, at the default instance.
- `cmap` formats 0, 4, 12 and 13 for Unicode, symbol and Macintosh Roman
  encodings. A Unicode or symbol subtable wins over a Macintosh one.

It refuses fonts whose only character maps use another format, and glyphs that
use Type 1 or arithmetic charstring operators, cubic `glyf` curves, or cyclic
composites. A character that maps to glyph 0 counts as missing. Portions of the
reader are from opentype.js ([license](OPENTYPE-LICENSE)).

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/text`; publishes as `@danielsimonjr/fourjs-text`.

## Optional shaping (RFC 0008)

The default `@fourjs/text` / `fourJS/text` entry has no wasm import. Bitmap layout
keeps its existing world-units-per-line convention. `IdentityShapingEngine` exposes
that code-point walk, including UTF-16 clusters; identity advances denote cells and
layout uses each atlas entry's pixel advance to preserve existing numbers exactly.
Other engines use 1000 font units/em: horizontal advances and offsets scale by
`size / 1000`. Glyph quad dimensions still come from the application's atlas.

```ts
import { NativeShapingEngine } from "fourJS/text/native";
import { layoutText } from "fourJS/text";

const shaper = new NativeShapingEngine();
const fontId = shaper.addFont(fontBytes);
const layout = layoutText("لا", fontSpecificAtlas, {
  size: 1,
  shaper,
  fontId,
  direction: "rtl",
  script: "arab",
  language: "ar",
  features: { liga: 1, kern: 1 },
});
shaper.dispose();
```

The engine makes no network requests. Font input is SFNT TTF/OTF,
with a 16 MiB default maximum and bounds-checked table ranges. TTC/WOFF/WOFF2 need
application-side conversion. Font IDs are monotonic within each engine. Each font
must have a matching `glyphsById` atlas: the built-in ASCII atlas does not rasterize
arbitrary fonts, and missing IDs deliberately use its fallback box.

`Text` and `Label` accept the shaping options at construction and retain the externally
owned engine. They do not dispose it. Features are copied so mutation of the options
object cannot silently alter a cached layout. Change text/size through existing setters
to invalidate layout; construct another node to change its shaping configuration.

Runs are logical-order records, placed from their right edge for RTL when `direction` is
set. With the native entry loaded, omit `direction` to resolve paragraph embedding
with UAX #9 and lay out runs in visual order (rule L2). A custom `paragraphBidi`
hook takes precedence. Explicit newlines break lines. Set `wrapWidth` to wrap shaped runs. Vertical text, rich spans and font rasterization remain separate features. Vertical requests throw `NOT_IMPLEMENTED`. Clusters are UTF-16 indices
in the original source, including the offset of preceding explicit lines.

The tests pin font hashes and recorded glyph results. The benchmark in
`benchmarks/text-shaping-init.mjs` measures construction, registration and
warm shaping separately.

Load typeface.json through the native JSON asset loader and pass its decoded value to `new TypefaceFont(data)`. `font.paths(text, { size })` returns editable native glyph paths. `font.geometry(text, { size, depth, tolerance })` returns a single mesh with optional extrusion, including the interior openings of letters. Size and baseline advances use scene units. The layout supports newlines, fallback glyphs, and horizontal or vertical typeface drawing order.

A registered OpenType font also supplies native outlines through `engine.paths(query, size)` and `engine.geometry(query, { size, depth, tolerance })`. Each query shapes one horizontal line. Kerning, ligatures, combining-mark offsets, and right-to-left placement follow the shaping result. Geometry preserves glyph holes in flat faces and extrusions.

`textGeometry(text, { font, size, depth, curveSegments })` builds a solid typeface
mesh with Three.js text defaults of size 100, depth 50 and 12 segments per curve.
The first cap starts at Z=0. Each glyph region has material slot 0 for caps and
slot 1 for its walls and bevels. Set `bevelEnabled` with `bevelThickness`,
`bevelSize`, `bevelOffset` and `bevelSegments` for rounded edges, or provide an
arc-length `extrudePath` and `steps` to sweep the outlines along a curve. Both
this builder and `font.geometry()` accept an `uvMapper` for solid text.

With fixed `curveSegments`, typeface geometry classifies glyph outlines and holes at the r187 font resolution before sampling the requested display resolution. Reducing subdivisions preserves the glyph’s contour roles. Omitting `curveSegments` from `TypefaceFont.geometry` retains tolerance-based flattening.

The r187-compatible `textGeometry()` entry point accepts signed depth. A negative value extends glyphs toward negative Z; a sweep uses its path to place each layer. With no font, the function returns r187’s default beveled square extrusion. Empty or whitespace-only text with a font returns empty position, normal and UV streams.

### OpenType outlines for text geometry

`parseOpenTypeTypeface(bytes, options)` from `fourJS/text/opentype` maps Unicode glyphs in a TTF or OpenType/CFF file to a `TypefaceFont`. Pass that font to `textGeometry(text, {font, size, depth})`. Set `reversed: true` to reverse every contour, including Bézier controls. The default encoded font limit is 16 MiB and can be changed with `maximumFontBytes`. The adapter uses the r187 TTFLoader scale and unkerned advances. Its tests compare with values recorded from r187. The native shaping entry point supports script shaping and ligatures.

### Migrating to TypeScript shaping

For horizontal Latin, Greek, Cyrillic and Arabic, import `NativeShapingEngine`
from `fourJS/text/native` or `@fourjs/text/native`. Replace the asynchronous
HarfBuzz factory with the constructor and remove the WASM fetch for this path.
The font bytes, fallback order, atlas, layout calls and disposal stay the same.

```ts
import { NativeShapingEngine } from "fourJS/text/native";
import { layoutText } from "fourJS/text";

const shaper = new NativeShapingEngine();
try {
  const fontId = shaper.addFont(fontBytes);
  const layout = layoutText("office", fontSpecificAtlas, {
    shaper,
    fontId,
    script: "Latn",
    features: { liga: 1, kern: 1 },
  });
  const paths = shaper.paths({ text: "office", fontId });
  // Consume the layout and paths here. Dispose meshes returned by geometry().
} finally {
  shaper.dispose();
}
```

Both optional entries register the paragraph bidi resolver. For direct
`shape` calls, split text into single-script runs and supply the direction.
Use a compatible application-provided `ShapingEngine` for Indic scripts, Khmer,
Myanmar and other scripts outside the four-script scope. Pass it as `shaper`
to `layoutText`. Keep a compatible engine for applications relying on
variation axes, device adjustments, higher alternate indices or unsupported
language-specific features. The old `fourJS/text/harfbuzz` and
`@fourjs/text/harfbuzz` imports have been removed. Compare your own fonts, including marks and fallback, before
changing a deployed application.

The TypeScript engine reads horizontal OpenType layout, including contextual
lookups and cursive attachment. It uses the first alternate, limits nested
lookups to eight levels and rejects nested reverse substitution. Expansion
is limited to 65,536 extra glyphs per segment and a shared per-call work budget.
The default layout plan and decoded outlines are cached per registered font.
Remove fonts or dispose the engine to release these caches.

### Four-script comparison (#1797)

Before removal both engines passed 22 reference cases on Noto Sans, Noto Sans Arabic
and a DejaVu Sans subset, including mixed-direction fallback and two orders
of shadda and vowel marks. The browser test exercises the native entry with
WebAssembly disabled. Matching these fixtures does not establish parity
across arbitrary fonts or every feature combination.

On a shared Linux host with Node 24.22.3, the benchmark harness measured
median microseconds per call after 100 warmups and 1,000 timed calls.
Each query specified the script and used the registered Noto font, with
RTL for Arabic. Registration and WASM initialization were outside the
timed region.

| Text   | HarfBuzz | TypeScript |
| ------ | -------: | ---------: |
| AV ffi |     9.08 |      14.85 |
| άβ     |     4.31 |       9.19 |
| Жизнь  |     4.05 |       9.22 |
| بِسْمِ    |     8.56 |      17.11 |

With Bun 1.4.2 `build --minify --target browser` and `gzip -nc`, the standalone
`src/native.ts` entry measured 64,682 bytes. The `src/harfbuzz/index.ts` entry
measured 56,646 bytes plus 147,831 bytes for hb.wasm. Both entries include
geometry and bidi support. Shared imports affect incremental download sizes.
