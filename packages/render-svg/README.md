# @fourjs/render-svg

SVG backend — §62's `svg` rung, a retained-mode vector renderer. Part of [fourJS](../../README.md).

```ts
import { SvgRenderer, registerSvgRenderer } from "@fourjs/render-svg";

const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
const renderer = new SvgRenderer();
await renderer.initialize({ canvas: svg }); // the <svg> is the "canvas"
renderer.resize(640, 360);
renderer.render(scene, views);

// or, through the §62 ladder:
registerSvgRenderer();
const picked = await resolveRenderer("auto", { canvas: svg });
```

## What's here

- **`SvgRenderer`** implements `@fourjs/render`'s `Renderer`. Per frame it projects unlit triangles on the CPU and writes one `<polygon points fill>` per triangle after one background `<rect>` per view that has a `clearColor`. The `viewBox` is `0 0 W H` in drawing-buffer pixels; the Y-up world (§7a, §48) is flipped into SVG's Y-down space in projection.
- **Retained mode.** Slot _n_ reuses slot _n_'s element every frame and an attribute is written only when its text changed: a static scene performs no DOM writes, the element count grows only with the draw count (extras are removed), and two runs serialize byte-identically (§33).
- **`registerSvgRenderer(registry?)`** / `isSvgSupported` mirror `registerWebglRenderer`; support means "`options.canvas` is an `<svg>`".
- **`SvgSurface`** is a structural seam (an element with `setAttribute` / `appendChild` / `removeChild` and an `ownerDocument.createElementNS`), so the package compiles without `lib.dom` and Node tests use a recording fake.
- **`statistics`** (`drawCalls` counts visible polygons and line segments, and `triangles` counts triangulated polygon faces) and `skippedItems`.

Line geometry uses independent endpoint pairs and supports indices and draw ranges. Each segment produces a retained SVG path. Its stroke uses the material color and opacity. Set width, cap and screen-space dash lengths with `renderer.setLineStyle(material, { width: 3, cap: "square", dash: [5, 2] })`. Calling `renderer.setLineStyle(material)` restores the default solid round one-unit stroke.

Within each render layer and explicit render order, polygons and line segments paint from far to near. Polygons use mean projected vertex depth and segments use the farther endpoint. Equal depths retain their input order. Set `renderer.sortElements = false` to keep faces together and order whole objects by their projected origins. Set `renderer.sortObjects = false` as well to keep the native render-list order.

## Limits (deliberate)

Triangles, lines, point clouds and sprites draw with flat fills or strokes. The SVG tier supports flat diffuse lighting, viewport clipping and painter sorting. Other kinds are counted in `skippedItems` and skipped with one development warning per kind. Triangles crossing the near or far plane produce a clipped polygon. Fully clipped triangles produce no element. Each view clips the projected output to its viewport rectangle.

Unit tests are colocated in `tests/` per §92; the browser gate is `tests/browser/backends-svg.spec.ts`.

Workspace name `@fourjs/render-svg`; publishes as `@danielsimonjr/fourjs-render-svg`.

## Antialiasing seams

Adjacent triangles that share an edge are antialiased independently by the SVG
rasterizer, so the shared diagonal of a quad blends two partial coverages and
can read slightly darker than the Canvas 2D or WebGL picture of the same scene
(measured: 480 of 230,400 pixels on a six-plane test scene). Set
`shape-rendering="crispEdges"` on the root `<svg>` when pixel agreement matters
more than smooth edges; the picture-agreement browser gate does exactly that.

Point clouds draw as retained square polygons. With size attenuation enabled, each footprint projects the point material size and the object's XY scale into the current viewport. With attenuation disabled, the size is in viewport pixels. Indexed draw ranges and optional per-point RGBA apply before depth sorting.

Sprites render their tint and opacity as a single clipped polygon. Native sprite anchors and dimensions control the footprint. `CameraFacingSprite` follows the active camera and supports its screen rotation and attenuation settings. Both sprite types participate in painter sorting.

Lit and standard triangle materials shade each face using its geometric world normal and centroid. The flat fill combines scene ambient light, directional lights, and linearly ranged point lights. Standard materials also apply their emissive color. Enabled vertex colors tint a face from its first indexed vertex, matching the r187 vector output.

Use `renderer.setWireframeStyle(material, { width: 2, cap: "square", join: "bevel" })` to draw mesh faces as closed strokes. Strokes use the face color after vertex tinting and lighting, along with material opacity. Passing `null` restores solid fills.

Use `renderer.setSceneElement(node, document => document.createElementNS(SVG_NAMESPACE, "text"))` to attach authored SVG content to a scene node. The factory creates an independent element for each viewport. Its root receives a translation to the projected world position. Place custom local transformations on children. Anchors use the node's current resolved world transform, respect ancestor visibility and layer masks, and interleave with geometry by depth. Set `renderOrder` or `renderLayer` in the third argument to override paint order. When element sorting is disabled, authored elements follow geometry in scene traversal order. Pass `null` to detach the element.

Call `projectScene(root, view)` to inspect native draw records, scene lights and clipped primitive vertices on the CPU without creating an SVG surface. Returned vertices and depths are in normalized device coordinates. Set `sortObjects` and `sortElements` independently in the optional third argument. For screen-sized geometry in normalized views, supply the resolved `viewportPixels`. Optional vertex-aligned arrays provide geometry UVs, normalized world-space shading normals and linear RGBA colors. Segment and polygon clipping interpolates those streams at each generated vertex. Primitive coordinates use the authored positions from static geometry and the current resolved world transform.
