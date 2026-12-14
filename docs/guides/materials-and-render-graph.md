# Materials and the render graph

Choose a material for the surface, then use a render graph to order scene
and effect passes. WebGL 2 and WebGPU consume the same sorted render list.

## The shipped materials

Here are two common uses of the §57 material family.

```ts
import { SpriteMaterial, UnlitMaterial } from "fourJS/materials";
import { Renderable, Sprite, Texture } from "fourJS/render";
import { planeGeometry } from "fourJS/geometry";

// Flat colour, straight (non-premultiplied) RGBA in 0..1 (§60a, §66):
const slab = new Renderable(
  planeGeometry({ width: 2, height: 1 }),
  new UnlitMaterial({ color: [0.16, 0.18, 0.24, 1] }),
);

// Recolour in place; setColor announces the change:
slab.material.setColor(0.1, 0.52, 0.45, 1);

// A textured quad. The texture is an RGBA8 buffer you own:
const texture = new Texture({ width: 6, height: 12, data: rgbaBytes });
const badge = new Sprite(new SpriteMaterial({ texture, tint: [1, 1, 1, 1] }), {
  width: 0.5,
  height: 1,
  anchor: { x: 0, y: 0 },
  renderLayer: 1, // draw after opaque shapes — sprites blend (§66)
});
```

The family, member by member:

- **`UnlitMaterial`** — one colour (optionally a texture map and vertex
  colours), no lights.
- **`SpriteMaterial`** — the sampled texture and a straight-RGBA tint;
  frame regions live on the `Sprite` node itself (below).
- **`LitMaterial`** — colour-only, mirroring `UnlitMaterial`, shaded by §68's
  directional light, `Scene.ambientLight`, and — since R-17 (2026-08-09) —
  up to eight point, spot and rectangular lights (`MAX_PUNCTUAL_LIGHTS`,
  `packages/render/src/lights.ts`; this paragraph named only the one
  directional light until 2026-08-29). It needs geometry carrying the
  optional `normals` attribute — `boxGeometry` and `planeGeometry` generate
  per-face normals; 2D shapes stay unlit and position-only.
- **`StandardMaterial`** — §59's metallic-roughness workflow (R-13,
  2026-08-08): `baseColor` (plus an optional `map`), `metalness`,
  `roughness`, `emissive`. The same class accepts `normalMap`, `occlusionMap`,
  clearcoat, transmission and iridescence. See the [material comparisons](../R187-MATERIALS.md)
  for tested combinations and backend differences.
- **`NodeMaterial`** — §60's shader-graph member (RFC 0001, 2026-08-28):
  shading is a serializable graph of closed operators, never a source string
  (§57's `ShaderMaterial` is **permanently unshipped** — spec revision 1.11).
  Use [shader light inputs](custom-shaders.md) for graph-defined lighting.

The base itself carries §57's shared render state on every member —
`opacity`, `transparent`, `blendMode` (`"normal"`, `"additive"`,
`"multiply"`, `"screen"`), `depthTest`, `depthWrite`, `colorWrite`, and
`stencil` (R-7, 2026-08-11) — with defaults that reproduce the pre-base
frame byte-for-byte.

Particles use `ParticleRenderable` (see the
[performance guide](performance-optimization.md)); geometry comes from
`fourJS/geometry`'s `boxGeometry`, `planeGeometry`, and `circleGeometry2D`.

On WebGL 2, four of the backend's pipelines are **registration seams**
(2026-09-11, the `registerSkinningPipeline()` shape): call
`registerShadowPipeline()` before a light's `castShadow` can produce a map,
`registerEffectPipeline()` before a `RenderGraph` copy / grade /
output-transform pass will draw, `registerParticlePipeline()` before a
`ParticleRenderable` is drawn, and `registerStandardPipeline()` before a
`StandardMaterial` surface is drawn (an owner decision — §59 is a core
family, and the seam still pays for itself in every bundle that shades with
`LitMaterial` alone). Each is one explicit call at application setup, never
an import side effect; an unregistered feature is skipped with one
development warning naming the call (shadows fall back to unshadowed
lighting; effects, particles and standard surfaces to absence — never a
Lambert stand-in), and a bundle that never calls one carries none of that
pipeline. §60 graph effects go through `registerNodeMaterialPipeline()`
instead. WebGPU compiles all four eagerly.

```ts
import {
  registerEffectPipeline,
  registerParticlePipeline,
  registerShadowPipeline,
  registerStandardPipeline,
  registerWebglRenderer,
} from "fourJS/render-webgl";

registerWebglRenderer();
registerShadowPipeline(); // §69: the depth-only caster pass
registerEffectPipeline(); // §70: copy, colour grade, output transform
registerParticlePipeline(); // §36: instanced billboards, trails, R-32 appearance
registerStandardPipeline(); // §59: the metallic-roughness surface
```

Facts of this tier worth knowing before you fight them:

- **Blending on shapes and meshes is opt-in per material.** The base's
  `transparent: false` default leaves blending off; set `transparent: true`
  (with `opacity` and a `blendMode`) to blend. Sprites and particles blend by
  construction, flag or no flag. This bullet said blending was "enabled for
  sprites and particles only" and that an unlit material's alpha "never
  reaches a blend equation" until 2026-08-29 — stale since §57's base landed
  2026-08-06.
- **Announce in-place colour edits.** `setColor` bumps `material.version`;
  writing components directly into the colour array requires a
  `material.markDirty()` after (the discipline `unlit-material.ts` records).
  This bullet claimed an in-place edit was "picked up next frame without
  touching `material.version`" until 2026-08-29.
- **Atlases work through `sprite.frame`.** §55's `frame` sub-rectangle
  uses bottom-left texel coordinates. `SpriteAtlas` validates and freezes
  named regions. `createSpriteClip` builds an ordinary step track on
  `frame`, so seeking and playback use the same `AnimationMixer` as other
  clips. Every key, including the last, lasts one frame interval.

```ts
import { SpriteAtlas } from "fourJS/assets";
import { AnimationMixer, createSpriteClip } from "fourJS/animation";

// Use the 6 × 12 texture and badge from the first example.
const sheet = new SpriteAtlas(texture, {
  idle: { x: 0, y: 0, width: 6, height: 6 },
  blink: { x: 0, y: 6, width: 6, height: 6 },
});
badge.frame = sheet.get("idle");
const blink = createSpriteClip("blink", sheet, ["idle", "blink", "idle"], 8);
const mixer = new AnimationMixer(badge).play(blink);
mixer.advance(1 / 8); // second frame
```

The sheet is metadata for one existing texture. `TextureAtlas` in
`fourJS/render` separately packs eligible textures into pages for batching.
[Atlas tests](../../packages/assets/tests/sprite-atlas.test.ts) ·
[Clip playback and UV checks](../../packages/fourjs/tests/sprite-clip.test.ts)

### Sprite sizing and labels

Use `CameraFacingSprite` for a camera-facing impostor. The default orientation
is spherical. Set `billboardMode: "cylindrical"` to keep the vertical axis
upright. A plain `Sprite` retains its authored orientation.

```ts
import { CameraFacingSprite, NineSliceSprite } from "fourJS/render";

const icon = new CameraFacingSprite(badge.material, {
  sizeMode: "pixels",
  width: 24,
  height: 48,
});
const panel = new NineSliceSprite(badge.material, {
  frame: { x: 0, y: 0, width: 6, height: 12 },
  left: 1,
  right: 1,
  bottom: 2,
  top: 2,
});
panel.resize(30, 20);
```

Pixel sizes refer to drawing-buffer pixels at the anchor before node scale,
rotation and any foreshortening. Pass physical dimensions to custom view list
builders. CPU picking uses the camera's last drawn size. When sharing one
camera across differently sized views, call `icon.worldMatrixForView` with
the selected size before a CPU query. Nine-slice borders use texels times
`unitsPerTexel` in local units. The center must have a positive size.
Dispose both nodes independently of the shared material and texture.

For a lit world-space quad, pass a `StandardMaterial` with `map` and
`normalMap` to `NormalMappedSprite`. For atlas text, pass
`{ text: "Motor", space: "billboard" }` as the third argument of `Text`
to face each view. Use a `ScreenCamera` for a flat overlay.

## From scene to draw calls (§64–§66)

There is no retained display list to manage. Each frame the renderer walks
the scene into a sorted **render list**:

```ts
import { buildInterpolatedRenderList, buildRenderList } from "fourJS/render";

const list = buildRenderList(scene, []); // live transforms
buildInterpolatedRenderList(scene, poses, alpha, list); // §43 render poses
```

For a skinned mesh the same call also refreshes the joint palette. Local
poses interpolate (position lerp, rotation slerp), then
`Skeleton.update(skinRoot, worldOf)` runs the palette product
`inverse(skinRootWorld) · boneWorld · inverseBind[i]`. Palettes are
**never** matrix-lerped — a 90° joint at `alpha = 0.5` is a 45° slerp,
not the average of two matrices — and nothing is written back into
`node.transform` (§42). The live-transform path (`buildRenderList`)
calls `update(skinRoot)` with no provider. See
[fixed-step simulation](fixed-step-simulation.md) for the pose buffer,
and `tests/integration/interpolated-skin-palettes.test.ts` for the
two-bone consumer check.

Inside a `renderLayer`, opaque items draw first. Each transparency pass sorts
by the nearest `Group.groupRenderOrder` and then the drawable’s `renderOrder`.
Equal keys keep scene traversal order. A new group starts at zero. Set
`group.groupRenderOrder = undefined` to inherit the enclosing group’s order.
A group order edit moves its descendants together on the next render, including
geometry sections sharing a material. Camera layer masks filter individual draws.
Group priorities apply across the shared render list for all views. Native scene files and Three ObjectLoader
JSON preserve the distinction between inherited and explicit ordering.

`SceneOptimizer.toBatchedMesh()` keeps independently editable groups in separate
batches. For a rigid hierarchy whose group priorities stay fixed, call
`toBatchedMesh({ groupOrder: "static" })` to combine draws from adjacent groups
with the same effective priority. To change those priorities, dispose the
optimizer’s batches, edit the groups and batch the scene again.

§66's other two keys ship as separate, opt-in verbs, for the recorded reason
that both permute co-planar draws a 2D scene depends on
(`render-list.ts`): key 3 (pipeline/material grouping) is
`groupRenderListByPipeline`, and key 4 (depth) is `sortRenderListByDepth` on
the per-view derived list (`view-list.ts`, R-8, 2026-08-09 — which is also
where frustum culling landed). This paragraph claimed a default sort "by
render layer, then kind (opaque unlit first, then blended sprites, then
particles), then material" until 2026-08-05; no such comparator has ever
existed, and until 2026-08-29 the correction overshot by claiming the sort
was `renderLayer`/`renderOrder` "and nothing else". The backend does track
the _current_ pipeline and only re-binds a program when the kind changes —
a per-run state-change saving on an already-ordered list, not a sort.

Two GPU backends consume the list (this paragraph named only one until
2026-08-29): the WebGL 2 backend (`WebglRenderer`, `fourJS/render-webgl`) and
the WebGPU backend (`WebgpuRenderer`, `fourJS/render-webgpu`), both with
cached GPU resources keyed by object identity and version; a particle item
becomes exactly one instanced draw whatever its count.

`Renderer` (§61) is the backend-independent interface; `NullRenderer` is the
headless implementation the determinism suites use. A backend registers
itself into `@fourjs/render`'s §62 registry only when the application calls
its `register*Renderer()` — `fourJS/application` itself imports no backend at
runtime, which is what keeps headless bundles free of GL (R-2/A-8).

## Compositing depth images (§66, §69)

Sorting by object origin cannot order two intersecting translucent surfaces at every pixel.
For layers you already have as CPU images, use a weighted blended resolve.
Give each image the same width, height and row orientation, straight linear RGBA8
bytes in `color` and one Float32 depth per pixel in `depth` (zero near, one far).
Use zero alpha for uncovered fragments. The opaque background rejects layers
behind it. Closer layers receive more weight and the uncovered fractions multiply.
This approximates transparency and discards ordering within a single layer.

```ts
import {
  RenderGraph,
  Texture,
  contactShadowPass,
  weightedTransparencyPass,
} from "@fourjs/render";

const graph = new RenderGraph();
const lit = new Texture({ width: scene.width, height: scene.height });
const final = new Texture({ width: scene.width, height: scene.height });
graph.addPass(
  "contact",
  contactShadowPass(
    scene,
    {
      lightSegment: [8, -2, -0.01],
      thickness: 0.025,
      bias: 0.001,
      strength: 0.4,
    },
    lit,
  ),
);
graph.addPass(
  "glass",
  {
    kind: "custom",
    execute(renderer, context) {
      const background = { ...scene, color: lit.data! };
      weightedTransparencyPass(background, layers, final).execute(
        renderer,
        context,
      );
    },
  },
  { inputs: ["contact"] },
);
graph.execute(renderer);
```

Here `scene` is the opaque depth image and `layers` contains the glass depth images.
The contact pass traces eight steps toward a directional light in an orthographic
view, moving eight columns and minus two rows while reducing depth by 0.01.
Only a front surface between the bias and thickness thresholds can darken a
receiver. Invisible and off-screen casters require shadow maps. The pass limits
each ray to 64 steps. These CPU passes require explicit readback for GPU inputs.
A later draw can sample the refreshed `final` texture. Dispose both textures when done.

## Which features to use

- **Backends (§62)**. WebGL 2 and WebGPU provide skinning and GPU picking.
  [Canvas and SVG](custom-renderer-backends.md) register separately for 2D scenes.
- **Render graph (§63)**. Passes execute in insertion order. Declare earlier
  producers in `inputs` so the graph can validate reads and calculate transient
  target lifetimes. Set `persistent: true` for transient results sampled
  outside declared inputs. `usageTransitions()` lists attachment and texture use.
  [Graph implementation](../../packages/render/src/render-graph.ts)
- **Batching (§65)**. Use `createGlBatching()` or `createWgpuBatching()`
  to merge compatible consecutive draws. Particle systems use instancing.
- **Lighting and effects (§68–70)**. Layer masks, environment lighting,
  rectangular emitters and clustered lighting complement the forward light
  slots. Use shadow maps for occlusion and effect passes for color grading
  and output conversion. [Lighting and shadow coverage](../AUDIT-120.md)

## Practical guidance

- Author colours as straight-alpha RGBA in 0…1 and keep a palette; the
  examples' colour-discipline notes exist because tests read hue. Blending
  on shapes is a deliberate opt-in (`transparent: true`), not a default —
  a scene that never opts in renders byte-identically to the pre-§57 tier.
- Overlap is resolved by depth: push scenery behind bodies (negative Z) and
  marks in front, rather than relying on draw order.
- One material instance per logical surface; share materials across nodes
  that recolour together (the glyph cache in `examples/ui-demo` shares one
  material per distinct glyph cell). Sharing also feeds §65's opt-in
  batching, which merges only runs that share a material **instance**.

## Cross-references

- §55, §57–§60, §60a, §61–§66, §68–§70 — the normative text.
- [Custom shaders](custom-shaders.md) (§60), the
  [performance guide](performance-optimization.md) (§86, batching numbers),
  and `docs/COMPATIBILITY.md` section 2 (the per-backend §62 tables).
- `examples/first-2d-scene` (sprites + text), `examples/ui-demo` (skins over
  unlit quads), `examples/particles-demo` (instanced batching).

### Procedural wood

`WoodMaterial` in `@fourjs/render` samples a three-dimensional grain field into an sRGB color map for the native standard PBR pipeline. It supports the ten r187 wood species, the raw, matte, semigloss and gloss clearcoat finishes, an optional local transformation matrix and individual grain parameters. The default projection covers a two-unit square in the local XY plane at viewing distance two. Set the bake dimensions to match the visible grain detail.

```ts
import { WoodMaterial } from "@fourjs/render";

const oak = new WoodMaterial({
  species: "white_oak",
  finish: "semigloss",
  width: 256,
  height: 64,
  project: (u, v) => [0.25 + u * 0.3, 0.1, 4 * v, 3],
});
```

The projection maps a texel center to local X, Y, Z and viewing distance. A longitudinal cut exposes different grain from an end-grain cut. Texture coordinates and the distance used for filtering are fixed at bake time. Construct a new material to change the projection. Disposing the material releases its generated map. Applications needing individual linear RGB samples can call `createWoodSampler` from `@fourjs/materials`. [GPU comparison with the r187 material](../../tests/browser/fixtures/wood-material.mjs)
