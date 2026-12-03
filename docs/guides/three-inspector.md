# Three.js inspector operations

The r187 inspector combines seven tabs with a renderer profiler and optional color-grading and shader-graph editors. FourJS exposes live parameter editing from `fourJS/diagnostics`. Its existing diagnostics APIs provide measurements for other tools.

| r187 operation                                                                                                                    | fourJS coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open a parameter group, change a number with a slider or keyboard, toggle a property, select a named value or run a button action | `ParameterInspector` binds native DOM controls to getters, setters and commands. The browser comparison edits camera zoom, visibility and layer masks against the actual r187 Parameters tab. Call `refresh()` after external updates.                                                                                                                                                                                                                                                       |
| Inspect render and compute timings and memory graphs                                                                              | MemoryInspector plots described resource bytes and shows an optional renderer’s cached geometries, sampled textures and color attachments. A third argument describes the application’s own program variants and general buffer and texture bytes, which the panel reports beside those counts. PerformanceInspector plots frame rate, CPU and GPU load and displays nested pass timings. Driver-only allocations, physical GPU residency and automatic backend pass breakdowns remain open. |
| Record, clear, inspect and export frame calls by hierarchy or count                                                               | FrameTimelineInspector records selected renderer and backend methods in call order. Browse their hierarchy, rank operations by frequency or export the raw calls.                                                                                                                                                                                                                                                                                                                            |
| Browse a shader output, split the viewer or maximize it                                                                           | TextureInspector previews live textures, render targets, screen graphs and named material expressions. A positioned viewport host enables fullscreen inspection and an adjustable split over the rendered scene.                                                                                                                                                                                                                                                                             |
| Filter console levels and copy messages                                                                                           | `ConsoleInspector` filters a 200-row history by severity and text, groups consecutive repeats and copies selected or visible messages. [Browser comparison](../../tests/browser/inspector-parameters.spec.ts)                                                                                                                                                                                                                                                                                |
| Persist settings, choose a renderer, or edit a color grade or shader graph                                                        | InspectorSettings persists preferences and exposes the selected backend. ColorGradingInspector edits ordered grading stages. ShaderGraphInspector edits individual inputs and live uniforms.                                                                                                                                                                                                                                                                                                 |
| Edit text or color fields, drag a numeric scrubber, rename or hide individual controllers                                         | `addText` and `addColor` bind live text and sRGB hex fields. Vertical pointer drags adjust numbers. Use `panel.controls[index]` to rename or hide a row. [Chromium comparison](../../tests/browser/inspector-parameters.spec.ts)                                                                                                                                                                                                                                                             |

```ts
import { ParameterInspector } from "fourJS/diagnostics";

const panel = new ParameterInspector(container, "Camera");
panel.addNumber(
  "Zoom",
  () => camera.zoom,
  (value) => {
    camera.zoom = value;
    camera.updateProjectionMatrix();
  },
  { min: 0.25, max: 4, step: 0.25 },
);
panel.addBoolean(
  "Visible",
  () => mesh.visible,
  (value) => {
    mesh.visible = value;
  },
);
panel.addAction("Reset", () => {
  camera.zoom = 1;
  camera.updateProjectionMatrix();
});
```

`dispose()` disconnects the panel's input handlers and removes its DOM subtree. The host and application objects retain their ownership. [Browser comparison](../../tests/browser/inspector-parameters.spec.ts) · [Control lifecycle tests](../../packages/fourjs/tests/inspector-parameters.test.ts)

## Console messages

Pass application or renderer messages to `addMessage()`. The panel keeps up to 200 rows and groups consecutive repeats of a message at the same severity. Its Copy button uses the current text selection inside the log, or copies all visible messages when the selection is empty.

```ts
import { ConsoleInspector } from "fourJS/diagnostics";

const log = new ConsoleInspector(container);
log.addMessage("info", "Scene loaded");
log.addMessage("warn", "Frame exceeded its budget");
log.setFilter("frame");
await log.copy();
```

Use `setActive(false)` when another tab takes focus. The panel counts unread warnings and errors until it becomes active again.

## Live texture previews

`TextureInspector` uses the source renderer to sample a live 2D color texture into an aspect-fitted preview. The texels display with opaque alpha and transparent letterboxing, matching the r187 Viewer. The same selector accepts a native render target's `colorTexture`. A readback presents the small preview on a separate canvas, leaving the application's display canvas intact. Refresh after drawing or uploading a new frame. Concurrent refreshes of one selected entry share the pending readback.

```ts
import { TextureInspector } from "fourJS/diagnostics";

const textures = new TextureInspector(container, renderer, 192, 128);
textures.add("Material / Albedo", albedoTexture);
textures.add("Scene / Color", sceneTarget.colorTexture);
await textures.select("Scene / Color");
await textures.refresh();
textures.remove("Material / Albedo");
textures.dispose();
```

The renderer needs node-material sampling and screen output effects. Register `registerNodeMaterialPipeline()` and `registerEffectPipeline()` for WebGL2, or `registerWebgpuNodeMaterialPipeline()` for WebGPU. The viewer owns its preview resources. Source textures, rendering contexts and scene targets remain application-owned.

To inspect integer data, register a 2D `rgba8sint` or `rgba8uint` texture with `add(name, texture)` and select its name. Use nearest filtering. After editing the texture bytes, call `texture.markDirty()` and `await textures.refresh()`. RGB channels use their integer values directly, so zero and negative components display black and values of one or greater reach full intensity.

WebGPU also accepts a single-channel `r32uint` storage texture from `renderer.createStorageTexture()`. Register it with `add()` and call `refresh()` after a compute pass writes to it. Its red channel displays in grayscale. The preview shows display colors. For a cube texture, choose **Cube face** to inspect one world-axis direction. The menu lists +X, −X, +Y, −Y, +Z and −Z. Code can select the same faces with `setLayer(0)` through `setLayer(5)`. [Renderer pixel comparisons](../../tests/browser/fixtures/inspector-texture-check.ts) · [Selection and resource lifetime tests](../../packages/fourjs/tests/inspector-textures.test.ts)

Register a non-integer 2D array texture with `add(name, texture)`. Select the entry, then choose its zero-based **Array layer** or call `await textures.setLayer(index)`. Each entry remembers its layer. If a replacement source has fewer layers, the next refresh clamps the selection to the last available layer. Normalized single-channel `r8unorm` sources display in grayscale in either dimension.

```ts
textures.add("Atlas", atlas);
await textures.select("Atlas");
await textures.setLayer(2);

// After changing layer 2 in the ArrayTexture's CPU data:
atlas.addLayerUpdate(2);
await textures.refresh();
```

The renderer samples the original array. Removing an entry or disposing the inspector releases its preview resources and leaves the application-owned atlas usable. The same selected layer appears in the thumbnail, split and fullscreen views. For a 3D texture, select **Volume slice** or call `setLayer(z)`. The viewer samples the center of that depth slice so linear filtering preserves its color. The same control updates on a live upload or a change in volume depth. Integer uploads require a 2D texture. [Layer comparisons against the r187 Viewer](../../tests/browser/fixtures/inspector-array-layers.mjs)

To inspect an intermediate in a surface material, pass its original graph node ID to `addExpression`. The inspector draws the expression on its preview quad. Uniforms, textures and storage buffers come from the source material on each refresh. A presentation callback can select channels or scale the displayed value. The source material keeps its original color output.

```ts
const b = new NodeMaterialBuilder();
const signal = b.uv().swizzle("x").multiply(b.uniform("gain", "float"));
b.output.color = b.vec4(0, signal, 0, 1);
const material = b.build({ uniforms: { gain: 0.5 } });
textures.addExpression("Surface / Signal", material, signal.nodeId);
textures.addExpression("Surface / Inverted", material, signal.nodeId, (v) =>
  v.multiply(-1).add(1),
);
await textures.select("Surface / Inverted");
material.setUniform("gain", 0.75);
await textures.refresh();
```

Scalar previews use grayscale and numeric vectors display as RGB with opaque alpha. For a matrix, return a scalar or vector such as `value.determinant()`. An expression that needs a binding must use one reachable from the source material. The preview uses the inspector quad’s geometry and camera. Removing or replacing a registration releases its preview after outstanding readbacks finish. The application owns the original material and its input resources. [Expression comparisons](../../tests/browser/fixtures/inspector-expression-frames.mjs)

To inspect a screen shader, pass its graph effect and a source color attachment. Each refresh evaluates the graph at the current source resolution with its current uniforms. The inspector owns the intermediate target and releases it when the entry is replaced or removed.

```ts
const view = new TextureInspector(container, renderer, 192, 128, viewport);
view.addGraph("Post / Threshold", thresholdEffect, sceneTarget.colorTexture);
await view.select("Post / Threshold");
await view.setDisplay("split");
```

Use a positioned `viewport` element that covers the scene canvas. Split screen draws the selected output to the right of the divider and exposes the live scene on the left. The slider moves the divider without another GPU readback. Fullscreen view covers that viewport. The thumbnail preserves source aspect ratio, while split and fullscreen sample across the entire viewport. Call `refresh()` after a viewport resize or when the scene changes. [Pixel comparisons](../../tests/browser/fixtures/inspector-texture-check.ts)

## Frame timing and resource memory

`MemoryInspector.sample()` reads the process-wide fourJS counters for geometry buffers, textures and render target attachments. The table includes live material counts. Its byte total represents the resource descriptions held by the application. Driver allocations such as compiled programs and staging buffers remain outside those counters. The graph retains 512 samples.

Pass a WebGL2 or WebGPU renderer to `new MemoryInspector(container, renderer)` to add three rows for that renderer. `sample().renderer` and `renderer.getResourceAllocations()` report retained geometry, sampled texture and render-target cache entries. Two meshes sharing one geometry count once. An uploaded texture counts once regardless of how many materials use it. A disposed or resized descriptor updates the count or size the next time its cache processes it. Renderer disposal clears all three counts.

The target row reports nominal color storage for the allocated dimensions and format, with one resolve image in addition to the samples of a multisample target. The process-wide history and byte total continue to track resource descriptions. Depth and stencil, internal pipelines and staging buffers, external texture handles, memory padding and driver residency fall outside the renderer measurements.

### Program, buffer and texture totals

`new MemoryInspector(container, renderer, describe)` adds three rows for what the application says it uploaded, and the same integers arrive on `sample().backend`. `describe` returns the distinct compiled program keys, one buffer entry per uploaded buffer, one texture entry per sampled texture and one entry per retained offscreen target.

```ts
import { MemoryInspector } from "fourJS/diagnostics";

const memory = new MemoryInspector(container, renderer, () => ({
  programs: ["unlit", "unlit:map"],
  buffers: [{ byteLength: geometry.byteLength }],
  textures: [{ width: 4, height: 4 }],
  targets: [{ width: 4, height: 4, samples: 4 }],
}));
memory.sample().backend;
// { programs: 2, buffers: 1, bufferBytes: …, textures: 1,
//   textureBytes: 64 + 320, targets: 1, targetColorBytes: 320,
//   targetDepthBytes: 0, totalBytes: … }
```

`summarizeBackendMemory(describe())` computes the same record without a panel, and `countProgramVariants(keys)` returns the distinct-key count. A buffer bills its own byte length. A texture bills width times height times depth times bytes per texel, optional mip levels (`generateMipmaps` or an explicit `mipmaps` list), or a known `byteLength` for block-compressed storage, then multiplies raster `samples`. A target bills colour bytes in `targetColorBytes` (per sample plus one colour resolve when multisampled) and depth bytes in `targetDepthBytes` (per sample, no resolve), matching the renderer cache row that reports colour attachments only. A 4x4 RGBA8 texture is therefore 64 bytes. A 4x4 RGBA8 target at four samples is 320 colour bytes. The panel reports a described program count with no size, because a program has no byte size it was told.

The counts describe what the application uploaded, not what the driver resident. r187's `renderer.info.memory` counts the same scene differently in several pinned ways — the comparison derives r187's expectation from the scene instead of copying fourJS:

- **Programs** — r187 bills a vertex and a fragment stage per surface variant, so its program count is twice the variant count fourJS reports.
- **Multisample targets** — r187 bills a retained target's colour texture at one sample with no resolve image; fourJS includes every colour sample plus one resolve.
- **Texture samples** — r187's texture formula ignores `samples`; fourJS multiplies them when the application describes multisampled sampled storage.
- **Mip chains** — r187 approximates generated mipmaps as `Math.round(size * 1.333)` (the `1.333` literal in `Info._getTextureMemorySize`, not 4/3) or sums explicit mip levels onto the base; set `generateMipmaps` or `mipmaps` on the description to match, otherwise only the base level is billed. A 16×8 RGBA8 generated chain is 682 bytes on both sides, not 683.
- **Compressed textures** — r187 records a one-byte placeholder; set `byteLength` to the real block storage. That placeholder is not copied.
- **Depth renderbuffers** — r187 does not bill a plain depth renderbuffer in `texturesSize` (only samplable depth textures); fourJS includes `targetDepthBytes` when the application describes a depth attachment.
- **Interleaved attributes** — r187 bills each attribute view at the full interleaved buffer size; fourJS expects one buffer `byteLength` per upload.

[Browser comparison against r187](../../tests/browser/fixtures/inspector-texture-check.ts) · [Package checks](../../packages/diagnostics/tests/inspector-backend-memory.test.ts) · [r187 formula probes](../../packages/diagnostics/tests/inspector-backend-memory-r187.test.ts)

`PerformanceInspector` reads CPU and GPU frame times from `app.stats` when application statistics are enabled. Pass the elapsed time between frames in seconds. The table shows milliseconds and caps overlapping GPU timings at the frame interval or nearest measured parent. A dash indicates an unavailable measurement. Wrap synchronous submissions with `measure()` to record nested CPU timings, or supply pass measurements from a backend profiler in the third argument to `sample()`.

```ts
import { MemoryInspector, PerformanceInspector } from "fourJS/diagnostics";

const memory = new MemoryInspector(memoryContainer, renderer);
const timing = new PerformanceInspector(performanceContainer);
timing.measure("Scene", () => renderer.render(scene, views));
if (app.stats) timing.sample(app.stats, elapsedSeconds);
memory.sample();
```

Both panels release their retained samples and remove their UI on `dispose()`. [Renderer allocation and timing comparisons](../../tests/browser/fixtures/inspector-texture-check.ts)

## Renderer frame timeline

FrameTimelineInspector records named synchronous renderer submissions. Click Record, submit frames, then click Stop and use the frame slider to inspect the ordered calls. The default history holds the latest 500 frames, matching r187. Each submission snapshots changes in draw, instance and triangle counts from the renderer’s existing statistics. A backend without enabled counters reports null for those fields. The caller supplies elapsed wall-clock seconds between frames for FPS. Use `observe()` to capture selected methods on a live renderer or backend. Nested calls retain their depth. The hierarchy groups consecutive matching operations and the count view ranks operations by frequency. The recording ends at synchronous submission.

```ts
import { FrameTimelineInspector } from "fourJS/diagnostics";
import { createRenderStatistics } from "@fourjs/render";

renderer.statistics ??= createRenderStatistics();
const timeline = new FrameTimelineInspector(container);
function renderFrame(id: number, elapsedSeconds: number) {
  timeline.beginFrame(id, elapsedSeconds);
  timeline.pass("Scene", renderer, () => renderer.render(scene, views));
}
// Read the capture as JSON after stopping.
const capture = timeline.exportJSON();
```

To inspect calls made by existing rendering code, attach the timeline before submitting a frame. Select Hierarchy to see nested calls, or Count to rank methods by frequency.

```ts
const unsubscribe = timeline.observe(renderer, ["render"]);
timeline.start();
timeline.beginFrame(frameIndex, elapsedSeconds);
renderer.render(scene, views);
timeline.stop();
unsubscribe();
```

The same timeline can observe explicit methods on a WebGL context, such as `drawElements`. Unsubscribing restores the original methods. `dispose()` releases any remaining subscriptions.

## Persistent editor settings

InspectorSettings mounts registered editors on demand and remembers which ones were enabled. “URL session” restores them on the same exact URL and clears preferences after navigation to a different URL. “Keep across origin” carries the choice to other pages on the origin. Clear settings closes mounted editors and removes the saved choices. The browser panel also works in memory when storage is unavailable.

```ts
import { InspectorSettings } from "fourJS/diagnostics";

const settings = new InspectorSettings(container);
settings.addBoolean("Show guides", true, (visible) => {
  guides.visible = visible;
});
settings.register("Color grade", (panel) => {
  panel.addNumber(
    "Exposure",
    () => grade.exposure,
    (v) => {
      grade.exposure = v;
    },
  );
});
```

Each editor binds controls to application state. Disabling an editor disconnects its controls. Disposing the settings panel retains its preferences for the next visit.

## Editing shader graphs

`ShaderGraphInspector` registers each material or effect graph with a name and a callback that applies edits to the running application. Select a node to edit its constant components or reconnect any of its inputs to an earlier node. Array operands, constructor components and texture gradients each have an individual selector. The fragment color selector connects a four-component node to the graph output. The node and graph JSON fields accept the native graph operators. Invalid edits leave the last working graph active and display an error.

```ts
import { ShaderGraphInspector } from "fourJS/diagnostics";

let effect = { kind: "graph" as const, graph: authoredGraph };
const editor = new ShaderGraphInspector(container, localStorage);
editor.add("Screen grade", effect.graph, (graph) => {
  effect = { ...effect, graph };
});
// Submit the current effect each frame.
renderer.renderEffect({
  kind: "effect",
  source: sceneTarget.colorTexture,
  target: outputTarget,
  effect,
});
```

The connection diagram arranges nodes by dependency depth. Click a node to select its corresponding controls. Drag the diagram to pan across wider or deeper graphs. Selecting a node in the list brings it back into view. The DOM controls also work with the keyboard.

The optional storage argument restores independent edits by name on the next visit. **Reset graph** restores the graph supplied at registration. `exportGraph()` and `importGraph(text)` serialize and load a selected graph. The application owns its bindings and resources. [Node editing, persistence and r187 rendering comparisons](../../tests/browser/fixtures/inspector-graph-editor-check.ts)

Use `editor.listenToScene(canvas, readView, graphForHit)` to connect scene picking. Return the current scene and camera from `readView`, and map the frontmost mesh or sprite hit to a registered graph name. An unregistered object occludes editable objects behind it. Clicking empty space clears the selection, and dragging leaves it in place. The returned picker exposes `object` and `refresh()` for updating the selection bounds after a transform. Disposing the editor removes its listeners and wireframe. [r187 scene picker comparison](../../tests/browser/fixtures/inspector-graph-pick.mjs)

Pass an optional fourth argument to `editor.add` to expose live uniform controls. For a material, pass `() => material` and update that variable when the graph apply callback builds a replacement. Each reachable scalar, vector or matrix has numeric fields. Matrix indices identify the column and row. Editing one component preserves the current values of its siblings and updates the next draw without rebuilding the graph. Call `editor.refresh()` after changing values elsewhere. The application owns uniform values and their persistence.

### Choosing the rendering backend

Construct `InspectorSettings` before initializing the application. Pass `settings.rendererSelection` to the application's `renderer` option or to `resolveRenderer`. **Force WebGL** selects `webgl2`. Clearing it restores the registry's automatic selection. The setting follows the chosen URL or origin storage scope. Supply `onRendererChange` to reinitialize the application or reload the page after a change. Reading or restoring settings leaves existing renderer instances under application control.

## Live color grading

ColorGradingInspector applies an ordered list of stages to a 3D lookup table. You can change exposure, white balance, brightness, hue, contrast, saturation and vibrance. Lift, gamma, gain and offset each have red, green, blue and master controls. Add, reorder, bypass or reset stages while a renderer uses the effect.

```ts
import { ColorGradingInspector } from "fourJS/diagnostics";

const grade = new ColorGradingInspector(container, [
  { kind: "exposure", params: { exposure: 0.5 } },
  { kind: "contrast", params: { contrast: 1.2, pivot: 0.4 } },
]);
renderer.renderEffect({
  kind: "effect",
  source: sceneTarget.colorTexture,
  target: outputTarget,
  effect: grade.effect,
});
```

The default table has 32 samples per axis. Pass a third constructor argument from 2 to 64 to choose a different resolution. `grade.exportLut()` returns a copy of the floating-point RGB samples in red-fastest order and the input domain. Dispose the editor when the application finishes using the effect. Drag a lift, gamma, gain or offset color wheel toward a hue to change its RGB balance. Distance from the center controls the strength. The channel fields and wheel update each other. Reset color balance keeps the master adjustment, and Reset stage restores all four channels. [WebGL2 and WebGPU comparisons](../../tests/browser/fixtures/inspector-grading-check.ts)

### Built-in grading presets

Use the Preset menu or call `grade.applyPreset("Vintage Warm Film")`. The six available names are exported as `INSPECTOR_GRADE_PRESETS` from `fourJS/diagnostics`. Each choice restores its ordered stages, editable wheel values and curves. An edit changes the displayed preset to Custom. Reset grade restores the neutral lookup table and its default stage order. [Three.js r187 presets](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/inspector/extensions/color-grading/LUTMath.js)

### RGB grading curves

Add a `{ kind: "curves", curves: { rgb, red, green, blue } }` stage to the color grading inspector. Each optional channel contains control points such as `[{ x: 0, y: 0 }, { x: 0.4, y: 0.6 }, { x: 1, y: 1 }]`. Supply normalized coordinates in strictly increasing input order. The master curve runs before the separate color channels. The cubic interpolation uses neighboring slopes and holds the nearest endpoint outside its input range.

Select a channel to see its curve. Click the plot to add a point, drag it to change the grade, or double-click an interior point to remove it. Delete and Backspace remove the selected interior point, and Escape restores the state at the beginning of the last drag. The first and last knots move vertically on the plot. Numeric fields and sliders provide precise input and output coordinates. Add point inserts a knot in the widest input interval. Removing a point, resetting the stage or changing its order updates the bound LUT. [Reference curves](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/inspector/extensions/color-grading/modules/CurvesModule.js) · [GPU comparison](../../tests/browser/fixtures/inspector-grading-page.mjs)

Choose **Save CUBE** to download the current table as a six-decimal text file or **Save PNG** for an 8-bit strip of blue slices. The PNG is `size²` pixels wide and `size` pixels high. Applications can supply their own save dialog using `grade.exportCube("My grade")` or `await grade.exportPng()`. Both formats round-trip through the native LUT loaders. [File download and r187 export comparisons](../../tests/browser/inspector-grade-files.spec.ts)

Choose **Import CUBE** to append a lookup table, then use **Mix weight** to blend between the incoming color and the imported result. The stage honors the file’s input domain, participates in reordering and bypass, and retains its table when reset. Call `grade.importCube(text, weight)` to load the same stage programmatically. Fractional input coordinates use trilinear interpolation. [File import and r187 GPU comparisons](../../tests/browser/fixtures/inspector-import-grade-check.ts)

### Editable grading projects

**Save grade project** writes a version-two JSON file with the ordered stages, their enabled states, curve knots, imported LUT samples and mix weights, the LUT resolution, and the renderer's tone mapping and exposure. **Open grade project** restores those settings. Applications can use `grade.exportProject()` and `grade.importProject(text)` for the same round trip. The editor reads and writes the module layout used by the r187 grading extension. It also opens older flat preset JSON, either as a parameter object or wrapped in `params`. Those files restore active stages in source order and keep the current LUT resolution and renderer settings when omitted. The native importer retains green-only curves and master-only wheel edits and appends any legacy imported tables in file order. Imported CUBE stages also preserve their input domains when restored in fourJS. Loading a project leaves the existing effect and texture bindings live, including across LUT resolution changes. FourJS samples all eight corners of a CUBE cell. The r187 inspector repeats its high-red, low-green corner on the lower blue plane, so some imported tables yield different fractional samples. [r187 interpolation source](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/inspector/extensions/color-grading/LUTMath.js#L156)

For the r187 output order, render the scene into a linear target, apply `grade.outputEffect` to a second target, then apply `grade.effect` to that result. The output pass preserves straight alpha, encodes sRGB and supports None, Linear, Reinhard, Cineon, ACES Filmic, AgX and Neutral tone mapping. Exposure applies when a tone mapper is active. Omit the output pass to grade an input that is already display-encoded. [Grading project and GPU comparisons](../../tests/browser/fixtures/inspector-grading-page.mjs)

### Connect to a running render graph

Call `grade.connect(graph, "present")` with the name of a compositor effect pass. Subsequent calls to `graph.execute(renderer)` draw the live grade at that point in the pipeline, including into a destination rectangle or a graph-managed target. An existing copy pass receives the LUT directly. A display output pass applies the renderer tone settings before the LUT. Other screen effects run first and their result is graded.

The **Grade scene** checkbox or `grade.sceneGradingEnabled = false` bypasses the grade and releases its intermediate target. Re-enabling restores the current edits. Call `grade.disconnect()` to restore the original pass, or dispose the inspector to release the LUT too. Removing the connected pass or disposing the graph also disconnects the inspector. The graph retains its pass order and dependencies. [Rendered composer comparisons](../../tests/browser/fixtures/inspector-grade-connection-page.mjs)
