# Custom shaders

Runtime expression selection, storage access and compute dispatch have separate native contracts. [TSL control flow and compute comparison](../R187-TSL-COMPUTE.md)

§60 specifies a shader and node-material system: a node-based material graph,
reflection metadata, and safe shader/plugin boundaries (§96). **It landed.**
RFC 0001 (accepted 2026-08-21) shipped on 2026-08-28: the shader-graph IR and
the authoring builders live in `fourJS/materials`, the §70 screen half in
`fourJS/render`, and each GPU backend carries an opt-in emitter —
`registerNodeMaterialPipeline()` on WebGL 2 (2026-08-28) and
`registerWebgpuNodeMaterialPipeline()` on WebGPU (WP-R1.9, 2026-08-29). This
guide said "there is no custom shader API yet … expect a declarative surface
rather than raw string injection" until 2026-08-29; what landed is exactly
that declarative surface, so this is now the guide to it.

## The unit of extension is a graph, never a source string

Nothing in the public surface accepts GLSL or WGSL text, at any tier, and that
is the design rather than a gap (§96, made binding by spec revision 1.11):

- §57's `ShaderMaterial` is recorded as **permanently unshipped** (RFC 0001
  Q1, owner decision). `NodeMaterial` is the material family's one sanctioned
  extension surface.
- Shading is a `ShaderGraph` — a JSON-serializable IR over a **closed** set of
  operators (`packages/materials/src/shader-graph.ts`). An operator the
  repository has not implemented is a compile error, never a value a backend
  quietly drops; widening the set is a versioned, reviewed act.
- Because the graph is data, every texture it samples is enumerable
  (`analyzeShaderGraph`), which is what lets `RenderGraph.validate()` run its
  feedback and ordering checks over a custom pass exactly as over a built-in
  one. A scene document can carry a picture, never a program.

## Compile a GLSL screen effect offline

From a built repository checkout, run `node tools/transpile-glsl.mjs gradient.glsl > gradient.json`. A shader can define reusable scalar and vector helpers alongside its `vec4 shade(vec2 uv)` entry point. The entry argument receives the native screen UV, with V increasing from bottom to top. The output is a validated `ShaderGraph` for the native graph effect on WebGL 2 and WebGPU. Set named uniforms through the graph effect's existing uniform bindings.

```glsl
uniform float gain;
vec4 shade(vec2 uv) {
  float ramp = smoothstep(0.1, 0.9, uv.y);
  return vec4(uv.x, ramp * gain, 0.0, 1.0);
}
```

This authoring subset supports float and vector uniforms and initialized locals, declared locals without an initializer (which read as zero until written), scalar literals, vector construction, swizzles, arithmetic, and selected floating-point builtins including `sin`, `dot`, `mix`, `clamp`, `smoothstep`, one- and two-argument `atan`, `inversesqrt`, `round`, `trunc`, `faceforward`, `refract`, and fragment derivatives (`dFdx`, `dFdy`, `fwidth`). Declare inputs with `uniform sampler2D image;` and bind them using the graph effect’s texture map. The converter supports `texture`, `texture2D`, optional bias, `textureLod`, and `textureGrad`. The converter also recognizes a ShaderToy-style `void mainImage(out vec4 fragColor, in vec2 fragCoord)` with a writable color output. Assign it before returning. A bare `return;` preserves the current color for that invocation and skips its remaining writes. Set the `iResolution` vec2 uniform to the screen pass dimensions in pixels when using coordinates or resolution. Fragment centers use bottom-left coordinates. `iTime` reads the native frame time and `iChannel0` through `iChannel3` are named graph textures. Scalar/vector helpers can call other helpers, reference uniforms, and overload by parameter type. Reachable helper bodies are inlined with lexical parameter and local scope. Entry parameters and locals can shadow a global; a helper that reads the global still sees its declared value. The compiler rejects recursive calls and caps inlining at 64 nested calls, 1,024 total calls, and 1,024 native graph nodes. Finite scalar comparisons support ternary expressions and `if`/`else if`/`else` branches, including early-return guards. Conditions may combine comparisons with `&&` and `||`. Branches can assign initialized local variables and then continue with shared calculations. Each branch has its own local scope. Every path through a ShaderToy entry point must initialize its output. The graph computes pure branch values and selects the result per pixel. Braced `for` loops unroll integral literal or global `const int` bounds. A static counter bound may be followed by `&&` comparisons against runtime values. Each iteration re-evaluates those comparisons against the current locals. They support ascending and descending strict or inclusive tests, fixed strides, per-fragment `break` and `continue` on the innermost loop, and scalar/vector local updates with `+=`, `-=`, `*=` and `/=`. Use `float(i)` to read an integer counter in shader math. Limits are 64 iterations per loop, 16 nested loops and 1,024 total iterations in addition to the graph-node cap. Helper input parameters are local copies. Assigning to a mutable input leaves its caller’s value intact. Helper functions can also declare output parameters: an `out` parameter is a write target, and an `inout` parameter both reads the caller’s current value and writes the result back. After the call the helper body’s final value for each output parameter lands in the caller’s variable, or in the caller’s swizzled component when the argument selects lanes. An `out` parameter the body never writes reads as zero of its declared type, and an `inout` parameter must receive an initialized argument. A `void` helper must declare at least one output parameter and carries its results only through them; a `void` helper cannot appear inside an expression, and a bare `return;` keeps the values written before it for the lanes that take that path. Mutable local vectors support component and swizzle assignments, including compound assignments. A write may target each lane once. Loops without a static upper bound, preprocessing, multiple ShaderToy passes and additional builtins are outside this subset. The converter runs during authoring. Applications load the resulting graph data through their usual validation and rendering paths.

For a float counter, an ascending loop can use `i < min(runtimeEnd, 8.0)`; a descending loop can use `i >= max(runtimeEnd, -2.0)`. Either argument may supply the static limit. Use an integral float literal or an unshadowed file-scope integer constant converted with `float(CONSTANT)`. The other argument is a scalar expression and can read a uniform, the current pixel or a local that changes inside the loop. The direction-appropriate `min` or `max` call must be the entire bound; trailing `&&` guards remain available. The same iteration and graph-size limits apply. [Live uniform and shrinking-bound fixture](../../tests/browser/fixtures/transpiler-capped-bound.glsl)

The helper comparison changes a file-scope integer used by a nested helper while an entry parameter shadows that name. The native graph and r187’s emitted GLSL and WGSL code sections produce the same WebGL 2 and WebGPU pixels. [Shader fixture](../../tests/browser/fixtures/transpiler-code-portion.glsl) · [Renderer comparison](../../tests/browser/fixtures/shader-code-portion-page.mjs)

Helper output parameters compile to writes in the caller’s scope: the fixture calls a helper that writes an out parameter, one that accumulates through an inout parameter and one that fans a vector out through two swizzled components, and compares the native graph, the fourJS-emitted TSL module and an independent formula on WebGL 2 and WebGPU. The r187 GLSL transpiler is drawn for the same snippet: its TSL encoder lowers out and inout parameters to by-value Fn parameters, so its emitted module leaves the caller’s variables untouched on both backends — the fixture pins that divergence rather than asserting agreement, and r187’s WGSL encoder emits pointer signatures without pointer call sites, which does not compile. [Out-parameter shader](../../tests/browser/fixtures/transpiler-outparams.glsl) · [Renderer comparison](../../tests/browser/fixtures/offline-glsl-outparam-check.ts)

Transfer encodings, RGB primary conversion and alpha association are available as graph expressions. [Display color and alpha](shader-display-colors.md)

### Emit a Three.js r187 TSL module

Use `node tools/transpile-glsl.mjs --format=tsl gradient.glsl > gradient.mjs` to compile the same source to a JavaScript module. Bun accepts the same arguments. The default output format is graph JSON. Both outputs share the parsing, type checking and bounded-loop limits above.

```js
import { MeshBasicNodeMaterial } from "three/webgpu";
import { uniform } from "three/tsl";
import createGradient from "./gradient.mjs";

const gain = uniform(0.75);
const material = new MeshBasicNodeMaterial();
material.fragmentNode = createGradient({ uniforms: { gain } });
gain.value = 0.5;
```

The factory uses the mesh’s first UV channel and Three’s frame time by default. Pass `coordinates` and `clock` to supply your own bottom-left UV and time nodes. Bind each uniform used by the output to a TSL node of its declared type and each sampled texture to a Three `Texture` in `textures`. For a ShaderToy entry that reads pixel coordinates, supply `uniforms.iResolution` as a vec2 node holding the current dimensions. A program sampling `iChannel0` reads `textures.iChannel0`. Uniforms and textures can be reused across material instances. [GLSL fixture](../../tests/browser/fixtures/transpiler-tsl-module.glsl)

The renderer comparison uses recorded r187 pixels of the fourJS module and of the module produced by r187’s ShaderToy decoder and TSL encoder for the same wave shader. A second scene compares texture gradients, live uniforms, nested choices and geometric functions with a handwritten TSL material. [Wave shader](../../tests/browser/fixtures/transpiler-shadertoy.glsl) · [Renderer comparison](../../tests/browser/fixtures/offline-tsl-check.ts)

## A first node material

`NodeMaterialBuilder` is the fluent authoring surface; `build()` validates the
graph and wraps it in a `NodeMaterial`, which is an ordinary §57 material —
hand it to a `Renderable` like any other:

```ts
import { planeGeometry } from "fourJS/geometry";
import { NodeMaterialBuilder } from "fourJS/materials";
import { Renderable, Texture } from "fourJS/render";

const texture = new Texture({ width: 4, height: 4, data: rgbaBytes });

const builder = new NodeMaterialBuilder();
const albedo = builder.texture(texture); // sampled at the mesh uv by default
const tint = builder.uniform("tint", "vec3");
const pulse = builder.sin(builder.time().multiply(2)).multiply(0.5).add(0.5);
builder.output.color = albedo
  .multiply(builder.vec4(tint.multiply(pulse), 1))
  .saturate();

const material = builder.build();
material.setUniform("tint", [1, 0.6, 0.2]);

const quad = new Renderable(planeGeometry({ width: 1, height: 1 }), material);
```

Facts worth knowing before you fight them:

- **The graph is immutable** — frozen at construction. Changing shading means
  building a new graph and a new material; that is what makes a backend's
  program cache a pure function of the graph.
- **One program per distinct graph, however many materials share it.** Each
  `NodeMaterial` owns its own uniform values and texture bindings
  (`setUniform` / `setTexture`), uploaded per draw; writing them does **not**
  bump `Material.version`, exactly like the rest of §57's render state
  (RFC 0001 Q3). A [draw hook](#per-object-uniform-values) can select a
  different value for each object sharing the material.
- **Validation happens at setup, loudly** (§85). A broken graph is refused
  with a `RangeError` naming the node while the code that built it is on the
  stack — a backend never validates inside a frame (§61).
- `builder.time()` reads §9 **render** time, never simulation time: a shader
  is a rendering artefact, and nothing downstream of one may become simulation
  input (§42/§43).

### Per-object uniform values

For regular WebGL2 and WebGPU color draws, use an `object` hook to choose
the uniform before the backend issues each draw. Assign the returned
material to both meshes. Set `selectedId` to the id of the highlighted mesh.

```ts
import { NodeMaterialBuilder } from "fourJS/materials";
import { setShaderDrawHooks } from "fourJS/render";

function highlight(selectedId: string) {
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(builder.uniform("tint", "vec3"), 1);
  const material = builder.build();
  const normal = [1, 1, 1];
  const selected = [1, 0.5, 0];
  material.setUniform("tint", normal);
  setShaderDrawHooks(material, {
    object({ objectId }) {
      material.setUniform("tint", objectId === selectedId ? selected : normal);
    },
    afterObject() {
      material.setUniform("tint", normal);
    },
  });
  return material;
}
```

The uniform belongs to the material. A write persists until another write,
so always supply a fallback for other objects and synthetic draws without
an id. The example also restores the default after each draw. Registering
new hooks replaces the previous set. Detach them with
`setShaderDrawHooks(material, null)` when highlighting ends.

The [paired r187 fixture](../../tests/browser/fixtures/shader-draw-events-page.mjs)
draws two meshes sharing one material. The [pixel assertions](../../tests/browser/fixtures/pipeline-event-check.ts)
check their distinct tints in both views across two frames.

### Cube textures

Sample a bound cube with `builder.texture(cube)` or declare a named cube with `builder.sampler("sky", undefined, "cube")` and call `material.setTexture("sky", cube)`. Both use the reflected camera ray and transformed geometry normal by default. Pass a world-space direction as the second argument for an explicit lookup. For refraction, pass `builder.cubeDirection(indexRatio)` and supply the ratio of the incident and transmitted indices of refraction. The direction follows the active perspective or orthographic camera. Use `builder.cubeDirection(indexRatio, "view")` to obtain camera-space components. The optional third argument accepts a local `position` and a view-space `normalView`. Supply the final shading normal for the visible side of the surface. Pass the same displaced position used by the vertex output when sampling an environment from a deformed surface. A named binding can be replaced after the material is built. Distinct sampler names can refer to the same initial cube and be updated independently. Use `.level(lod)` for an explicit mip level or `.bias(offset)` for a fragment mip bias. [Rendered comparisons](../../tests/browser/fixtures/cube-accessors-page.mjs)

## Registering a backend's node pipeline

The emitters are the largest modules either backend owns, so neither is linked
by default — an application opts in with one call per backend, the same seam
as `registerWebglRenderer()` and the §37 solver registry:

```ts
import { Application } from "fourJS/application";
import {
  registerNodeMaterialPipeline,
  registerWebglRenderer,
} from "fourJS/render-webgl";

registerWebglRenderer(); // §62 registry: "auto" can now pick WebGL 2
registerNodeMaterialPipeline(); // §60: links the GLSL emitter + program cache
// A §70 graph effect draws through this same node pipeline; the *fixed*
// effects (copy, grade, output transform) are a separate seam on WebGL 2 —
// `registerEffectPipeline()` (2026-09-11) — and are not needed for this page.

const app = new Application({ renderer: "auto", canvas });
await app.initialize();
```

On WebGPU the pair is `registerWebgpuRenderer()` and
`registerWebgpuNodeMaterialPipeline()` from `fourJS/render-webgpu` (the WGSL
emitter, WP-R1.9). Registration compiles nothing: programs compile lazily, per
distinct graph, on the first draw that needs one.

**An unregistered node material is skipped, not drawn flat**, with a one-time
§85 development warning naming the fix. A graph the author wrote is a specific
picture, and drawing an unrelated one would be worse than drawing nothing
(RFC 0001 §4).

## Shader operators

Build expressions from constants, uniforms, attributes, textures and time.
For example, use `swizzle` to select components, `dot` to project one vector
onto another and `mix` to interpolate between colors. See the
[builder](../../packages/materials/src/node-material-builder.ts) for the
operator signatures, including matrix operations and texture reads. The
[graph validator](../../packages/materials/src/shader-graph.ts) checks
operand types and the domain in which each expression runs.

Two domains, fixed at builder construction:

- **`"surface"`** (the `NodeMaterialBuilder` default) shades a `Renderable`
  and may read the four R-19 vertex attributes: `position`, `normal`, `uv`,
  `color`.
- **`"screen"`** shades a §70 full-screen pass; only `"uv"` is readable there
  (the pass's own normalized coordinate — there is no mesh).

Bounds, checked at validation: at most `MAX_SHADER_GRAPH_NODES = 1024` nodes
and `MAX_SHADER_GRAPH_TEXTURES = 8` distinct samplers per graph (§96 input
bounds — a graph is JSON a scene document may some day carry).

Call `direction.transformDirection(matrix)` to apply the linear part of a mat3 or mat4 and normalize the result. For an orthonormal view matrix this converts a world-space normal to view space. Use `normal.transformNormalByInverseViewMatrix(viewMatrix)` for the reverse conversion.

## Vertex displacement

A `"surface"` graph may assign `output.positionOffset` — a `vec3` object-space
displacement added to `position`:

```ts
const builder = new NodeMaterialBuilder();
const position = builder.attribute("position");
const wave = builder
  .sin(position.swizzle("x").multiply(6).add(builder.time()))
  .multiply(0.1);
builder.output.color = builder.constant([0.2, 0.5, 0.8, 1]);
builder.output.positionOffset = builder.vec3(0, wave, 0);
const material = builder.build();
```

A displacement is **not** a transform: §42's authority model is untouched and
the physics world is not told — a displacing material on a collider draws away
from where it collides, by decision (RFC 0001 Q4). Texture nodes cannot feed
`positionOffset` at this tier (the displacement runs in the vertex stage,
where implicit-derivative sampling does not exist); the graph is refused at
validation rather than left to a driver.

## Screen graphs: custom full-screen passes (§70)

The same IR in the `"screen"` domain is `GraphEffect` — §70's "custom
full-screen passes", as data, driven through the `RenderGraph` like every
built-in effect. `ShaderGraphBuilder` (the domain-agnostic base) authors it;
the `"source"` sampler is the pass's input, and uniform values live on the
pass:

```ts
import { ShaderGraphBuilder } from "fourJS/materials";
import { RenderGraph, RenderTarget } from "fourJS/render";

const sceneColor = new RenderTarget({ width: 512, height: 512 });

const screen = new ShaderGraphBuilder("screen");
const texel = screen.sampler("source");
const gain = screen.uniform("gain", "float");
screen.output.color = screen.vec4(
  texel.swizzle("xyz").multiply(gain),
  texel.swizzle("w"),
);

const graph = new RenderGraph();
graph.addPass("world", { root: scene, views, target: sceneColor });
graph.addPass(
  "warm",
  {
    kind: "effect",
    source: sceneColor.colorTexture,
    effect: { kind: "graph", graph: screen.graph(), uniforms: { gain: 1.2 } },
  },
  { inputs: ["world"] },
);
graph.execute(renderer);
```

A graph naming samplers beyond `"source"` declares each in
`GraphEffect.textures`, which is precisely what keeps the pass's full sample
set visible to `RenderGraph.validate()` — a `GraphEffect` pass does **not**
emit the `"opaque"` issue a `CustomRenderPass` does, because the graph can see
inside it. `"screen"` graphs must omit `positionOffset` (no vertices to move).

## Reading scene lights: the `"lights"` family

A `"surface"` graph reads the §68 light set through `builder.light(member)`;
the renderer binds it, the graph declares no uniform. Scalar members:
`ambient`, `directionalDirection`, `directionalColor`, `cameraPosition` (all
`vec3`) and `punctualCount` (`float`). Array members take a float index,
clamped into `SHADER_LIGHT_SLOTS - 1 = 10`: `punctualPosition`,
`punctualColor`, `punctualDirection` (`vec3`) and `punctualParams` (`vec4`:
range, cos outer, cone scale, spot flag; `w > 1.5` marks an extra directional).
Values are exactly what `SceneLights` and the WebGPU `LIGHT_UNIFORM_*` block
carry, so a node material computes its own shading from them. Surface vertex expressions can read `cameraPosition`. The remaining light members require the fragment stage. A material that reads no light member
collects nothing and pays nothing.

## Storage buffers (§82, WebGPU only)

`builder.storage(name, type, count, index)` reads one element. Use `float`,
`int`, `uint` or a two-, three- or four-component vector of one of those
types. The float index is truncated and clamped to `[0, count - 1]`. Bind
a `ShaderStorageBuffer(type, count)` with `material.setStorage(name, buffer)`.
Write tightly packed components to `buffer.data` and call `markUpdated()` to
upload them. Signed and unsigned integer buffers preserve all 32 bits. Each
three-component vector occupies four words in a GPU compute buffer bound to
the same graph. A surface graph can read up to four buffers of at most 65,536 elements each.

Vertex displacement, clip distances and interpolated values can read the same bound allocation as fragment color. Each entry of `material.reflection.storage` records its live `stage` as `"vertex"`, `"fragment"` or `"both"`. To draw compute results directly, call `computeBuffer.bindNodeStorage(material, name)`, dispatch the compute pass, then draw the material with the same WebGPU renderer. The returned function restores the material’s CPU binding. Binding sizes use the declared element count and WGSL array stride. Unbound or disposed buffers and graphs exceeding device stage or range limits skip the draw. WebGL 2 skips draws using storage buffers.

## Compile-time defines and `select`

`builder.define("FANCY")` sets a named boolean and `builder.select("FANCY",
a, b)` picks `a` when it is true, else `b`. Resolution happens at compile time:
the dead branch is never emitted and its uniforms, samplers and buffers are
not reflected. `specializeShaderGraph(graph, { FANCY: false })` returns a
frozen, memoised graph for one define set (the sorted define set is the cache
key), so a thousand materials with the same set share one object. Two
define sets whose emitted source is identical share one compiled program. This
is in addition to `ShaderVariantSet`, which stays the finite-alternatives tool.

## Reusable functions, variants, and diagnostics

`new ShaderFunction({ name, graph, parameters, result? })` defines a safe named
subgraph. Parameters name every uniform in the declaration; `result` defaults
to the graph's colour output and can instead select a typed intermediate node.
`fn.call(builder, ...arguments)` substitutes typed operands and remaps the
subgraph into the caller's scope. Repeating the same call with identical argument
expression handles reuses its result. Named samplers and storage buffers keep their declared binding types. A function that reads a mesh index uses the vertex or instance index at the draw that called it.

Use `vector.withComponents(pattern, value)` to copy a floating-point vector with selected lanes replaced. Supply a distinct `xyzw` lane for each component of the replacement. For example, `uv.withComponents("yx", uv.swizzle("xy"))` swaps the original coordinates. The returned expression has the source vector’s type.

Use `builder.variable(initial)` to hold a scalar or vector while building expressions. `local.assign(expression)` replaces the current value with another expression of the same type. Each read of `local.value` captures the expression that was current at that point.

```ts
const brightness = builder.variable(builder.uniform("brightness", "float"));
const before = brightness.value;
brightness.assign(before.multiply(0.5));
builder.output.color = builder.vec4(before, brightness.value, 0, 1);
```

The plugin registry accepts the same JSON-safe declarations through
`SHADER_OPERATORS` → `registerDefinition()`, with `getDefinition()` for lookup.
The closed operator set remains enforced at runtime as well as in TypeScript.

`new ShaderVariantSet({ warm: warmGraph, cool: coolGraph }).select("warm")`
selects a frozen graph alternative. Equivalent emitted sources share a backend
program; different alternatives retain independent reflection and resources.
This is a finite variant family; for per-define specialisation inside one graph see the previous section.

Set `builder.captureStackTrace = true` before authoring the expressions you want to diagnose. If a later `builder.graph()`, `builder.build()` or `builder.typeOf(expression)` rejects one of those nodes, catch a `ShaderGraphError` from `@fourjs/materials`. Its `nodeId` identifies the invalid expression, and `error.stackTrace?.getError(error.message)` formats its authoring frames with files, lines and columns. Each frame’s `source` retains the script path for disambiguating files with the same name. The traced error retains the original validation error in `cause`. Graph-wide validation errors have a null node ID, and authoring frames depend on the JavaScript host providing a stack. Capture is off by default and the graph snapshot contains only shader data.

Use `shaderNodeUseCounts(graph)` from `@fourjs/materials` to see which expressions a variant will compile. Index `vertex` or `fragment` by `expression.nodeId` to get the number of direct input and output references in that stage. A specialized `select` counts its selected input. A live `choose` counts both alternatives. A varying counts its shared vertex source once. Reusing the same sampled expression in two channels emits a single lookup per participating stage. Independent sample nodes retain their own lookups. The counts describe the generated graph before GPU driver optimization.

To trace a material from authoring to compiled shader, call `builder.build({ textures })` to bind the inputs and obtain the validated graph, then use `shaderNodeUseCounts(material.graph)` to find which stages consume each expression. Pass the same graph to `emitShaderGraphGlsl` from `@fourjs/render-webgl` or `emitShaderGraphWgsl` from `@fourjs/render-webgpu` to inspect the resulting texture reads. The WebGL2 and WebGPU fixture follows r187’s setup, analysis and generation of a sampled expression, checks which material input each path binds, and compares the emitted reads with rendered pixels. [Build stage comparison](../../tests/browser/fixtures/shared-shader-samples-page.mjs)

Use `inspectShaderNode(emittedProgram, expression.nodeId)` from `@fourjs/materials` to inspect a particular expression after compilation. Each result includes the generated declaration, complete source text, shader stage, and one-based line and column. Nodes shared across stages can have multiple results. An unreachable node has none.

Both emitters expose `sourceMap`: one-based line/column locations, graph node IDs,
and stages. GLSL maps are separated into `vertex` and `fragment`; WGSL has one
module map. WebGL compilation errors include these maps in their context.
`WgpuNodePipelineStore.compilationErrors` retains mapped asynchronous WebGPU
compiler errors; development warnings include the affected graph nodes.

### Inspecting types and composing calls

Use `shaderTypeForWidth` to infer a float, vector or matrix from a literal’s component count. Four components default to a vector. An explicit `mat2` still selects a 2×2 matrix. `shaderTextureValueType(texture)` reports the stored channel type, such as `float` for R8, `vec2` for RG8 or `ivec4` for signed RGBA. The texture inspector uses it to display single-channel textures in grayscale. The renderer’s format and sampling capabilities determine which resources it can upload. [Type comparisons](../../packages/materials/tests/shader-node-utilities.test.mjs)

A shader function accepts positional operands or one record keyed by its declared parameter names. `fn.call(builder, { right, left })` binds each value by name regardless of insertion order. To specialize an existing graph, pass a merged scope to `overrideShaderInputs`. `mergeShaderInputContexts(outer, inner)` retains substitutions and compile-time switches from both scopes. The inner scope wins where a node ID or switch name repeats. [Rendered comparison](../../tests/browser/fixtures/shader-input-context-page.mjs)

For reproducible diagnostics, `hashText` from `@fourjs/diagnostics` hashes ordered UTF-16 code units using the same checksum as `hashFloats`. Incremental checksums accept mixed text and numbers with `addText` and `addFloats`. FourJS uses 32-bit FNV-1a over its numeric quantization grid. The r187 shader helpers use 53-bit hashes over integer words, so cached keys are specific to their generating engine. [Checksum comparisons](../../packages/diagnostics/tests/shader-checksum-reference.test.mjs)

### Native code snippets as graph declarations

The r187 `nodes/code` helpers take native source text. fourJS keeps its promise
that no material is a source string (§60, revision 1.11), so the same authoring
call compiles a **small closed arithmetic subset** into graph nodes and the
source never reaches a backend:

```ts
import { shaderCall, shaderFunctionNode } from "fourJS/materials";

const addQuarter = shaderFunctionNode(
  "float addQuarter(float x) { return x + 0.25; }",
  [],
  "glsl",
);
const value = shaderCall(builder, addQuarter, builder.uniform("x", "float"));
```

`shaderCodeNode(source, includes?, language?)` carries declarations other nodes
may call (`code`), and `shaderFunctionNode(source, includes?, language?)` is one
callable declaration (`FunctionNode`). `shaderFunctionCallNode(builder, fn, { x })`
takes a parameter record and `shaderCall(builder, fn, x)` puts the function
first, as r187 does. `shaderExpressionNode(builder, snippet, nodeType?)` evaluates
one snippet (`ExpressionNode`); the node type is the second argument.
The language is explicit because r187 defers it to the active backend, while a
graph must be spelled once. The subset is decimal literals, parameters, locals,
`+ - * /`, unary minus, `xyzw` swizzles, scalar and vector construction and calls
into declarations or includes; `out`/`inout` parameters, control flow, samplers
and matrices are refused. A snippet outside the subset is an authoring error, not
a value a backend silently drops.

Both backends compare the seven GPU names with r187 at three inputs each; the
GLSL row uses `vec4(...)` and the WGSL row `vec4<f32>(...)`. [Code-node fixture](../../tests/browser/fixtures/shader-code-nodes-page.mjs) · [CPU oracle](../../tests/browser/fixtures/shader-code-nodes-expected.mjs) · [Package checks](../../packages/materials/tests/shader-code-nodes.test.mjs)

### Reusable graph functions with `shaderTslFn`

`shaderTslFn(builder, body, layout?)` is the r187 `Fn` factory. r187 defers the
body until a backend compiles a call site; a fourJS graph is data, so the body
runs once per call while the graph is authored and its result is inlined at the
call site. A declared function that is never called contributes no node, and
calling `generate()` on it throws where r187 reports the same mistake through
the renderer's logger.

```ts
import { shaderTslFn } from "fourJS/materials";

const addQuarter = shaderTslFn(builder, ({ x }) => x.add(0.25));
const value = addQuarter(builder.uniform("x", "float"));
```

The body receives its parameters the way r187's proxy hands them over: a single
record argument answers by name, and any other name yields the call's arguments
in access order, so `([a, b]) => a.multiply(b)` and `(...values) => vec3(...values)`
both work. Reading past the last argument yields `undefined`, which is what makes
a destructuring default (`({ x = fallback }) => …`) apply only when the call omits
the argument. The optional layout is `null` by default, a type string when only
the return type is declared, or an object of declared inputs — abbreviated as
`{ x: "float", return: "float" }` or full as `{ inputs: [{ name, type }], return }`.
A declared input type is checked against the argument, and a declared return type
against what the body builds.

### Frame time

`shaderTime(builder)` is the r187 `time` uniform: accumulated seconds since the
first rendered frame, in a `shaderTime` float uniform. Keep a `ShaderFrameClock`
and write its `time` from a `"frame"` draw hook beside the `shaderDeltaTime` and
`shaderFrameId` writes; a wall-clock reading is not the same value.

```ts
const clock = new ShaderFrameClock();
setShaderDrawHooks(material, {
  frame: () => {
    clock.update();
    material.setUniform(SHADER_TIME_UNIFORM, clock.time);
  },
});
```

Both backends compare the `Fn` rows and five `time` frames at explicit steps
against r187 and an independent CPU schedule, including a frame that advances
neither clock. [Code-wrapper fixture](../../tests/browser/fixtures/shader-code-wrappers-page.mjs) · [CPU oracle](../../tests/browser/fixtures/shader-code-wrappers-expected.mjs) · [Package checks](../../packages/materials/tests/shader-code-wrappers.test.ts)

The r187 `glsl`, `glslFn`, `wgsl` and `wgslFn` source injectors have **no**
fourJS counterpart: §96 and RFC 0001 forbid a source-string material at every
tier, so the supported surface is the typed graph plus the closed-subset compiler
above. That decision is recorded in #1405.

## Uniform blocks

Call `builder.useUniformBlock()` before `graph()` or `build()` to select padded
std140 on WebGL. Uniform names, logical types, and `setUniform()` do not change.
Scalars/vectors occupy 16 bytes and matrices 64 bytes; surface materials upload
one block per draw. WebGPU already uses a block. Individual WebGL uniforms remain
the default. The deterministic 16-scalar measurement reduces upload calls from
16,000 to 1,000 over 1,000 draws while increasing payload from 64,000 to 256,000
bytes; this is not a GPU timing result. See the
[RFC 0001 addendum](../rfcs/0001-shader-extension-addendum.md) for the design,
measurement command, limits, and screen-effect upload behavior.

## Procedural checker

`shaderChecker(builder)` returns a scalar mask from the first UV channel.
Each unit square contains four cells. The lower-left cell has value zero and
its horizontal and vertical neighbors have value one. Pass a coordinate expression
such as `shaderChecker(builder, builder.uv().multiply(4))` to change the repeat
frequency. Negative coordinates repeat with the same half-unit boundaries.

## MaterialX arithmetic and color

The [MaterialX shader inventory](materialx-shader-functions.md) maps all 49
public r187 MaterialX functions to comparison evidence or open questions.

For floating-point scalar and vector expressions, `add()`, `multiply()` and
`divide()` accept the same optional second operand as MaterialX TSL. Addition
defaults to zero, multiplication and division to one. Typed MaterialX file
nodes also default an omitted first operand to zero.

`shaderRgbToHsv(builder, rgb)` and `shaderHsvToRgb(builder, hsv)` operate on
live `vec3` expressions. Hue is measured in turns, and values above one retain
their HDR range. RGB gray has zero hue and saturation. HSV saturation below
0.0001 produces gray, following the MaterialX shader convention.

The MaterialX reader evaluates constant `rgbtohsv` and `hsvtorgb` color3 nodes.
An image-connected conversion in an unlit surface runs per fragment. Alpha
can travel separately through the graph. File support here covers color3.

## Scope limits in RFC 0001

The following are outside the material graph contract.

- Texture-backed storage fallbacks on WebGL, additional vertex-stage light reads and writable storage bindings in material graphs.
- Persistent uniform blocks attached to individual renderables. Use the [per-object draw hook](#per-object-uniform-values) to select values during rendering.

## Cross-references

- §60 (shader system), §60a (color management), §70 (post-processing), §96
  (security boundaries), §57 (material model); RFC 0001
  (`docs/rfcs/0001-shader-and-node-material-system.md`).
- `packages/materials/src/shader-graph.ts` — the IR and its validation rules;
  `packages/materials/src/node-material-builder.ts` — the builders;
  `packages/render-webgl/src/gl-node-program.ts` and
  `packages/render-webgpu/src/wgpu-node-program.ts` — the two emitters.
- [Materials and the render graph](materials-and-render-graph.md) for the
  material families and the render-list contract beneath all of this.

A surface graph can sample the shadow of a specific directional light with
`builder.directionalShadow(worldPosition, worldNormal, lightIndex)`. The index
runs from 0 (the primary light and default) to 3 in visible, layer-matched
scene traversal order. An absent light, an unshadowed light or a receiver with
shadows disabled yields visibility 1. The secondary maps require the WebGL
shadow atlas or the WebGPU shadow receiver.
