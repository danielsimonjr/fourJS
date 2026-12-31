# @fourjs/geometry

Geometry primitives and buffers. Part of [fourJS](../../README.md).

Implements the MVP tier of §50–53 in [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 3 (§106). Coordinates follow the §7a right-handed Y-up convention.

Use `circleSectorGeometry2D({ thetaStart, thetaLength })` to build an indexed disk sector. Both angles are in radians. A negative sweep reverses its winding.

Use `planeGeometry({ widthSegments, heightSegments })` to subdivide a lit XY plane along either axis. Each grid vertex has a +Z normal and planar UV coordinates.

Use `tiledGroundGeometry({ subdivisions: { w: 4, h: 3 }, precision: { w: 2, h: 2 } })` to build a +Y-facing XZ floor. Each of the twelve tiles has four quads and independent unit-square UVs. The first tile starts at (-1, 0, -1). Set `xmin`, `xmax`, `zmin` and `zmax` for custom bounds.

For an annular sector, pass `thetaStart` and `thetaLength` to `ringGeometry()` in radians. Negative sweeps reverse winding, and sweeps beyond a full turn overlap.

## Animate a flexible mesh

Bind one `WaveDeformer` to each independently moving mesh. The controller captures the initial positions, normals and tangents.
The wave starts at `startX` and reaches full amplitude at `fullX`. Each update uses the captured pose.

```ts
import { WaveDeformer } from "@danielsimonjr/fourjs/geometry";

const wave = new WaveDeformer(geometry, {
  startX: 3,
  fullX: 20,
  wavelength: 39,
});
wave.update(seconds * 1.8, 2.6, 0.9);
```

The phase uses radians. The amplitudes use local Y and Z distances.
Call `wave.update(0, 0)` to restore the original pose.
See [Skyreef](../../examples/skyreef/whale.ts) for a body and two fins that share the same wave.

## Editing a stroke in place

With the staged development packages, attach a mesh for each drawing command
once. The IDs follow drawing order from zero. A move does not get an ID, and
a closing edge does. The example moves the end of the second line, updating
that line and the closing edge. The first line keeps its vertex storage.

```ts
import { Path, PathStrokeSegments } from "@danielsimonjr/fourjs/geometry";
import { UnlitMaterial } from "@danielsimonjr/fourjs/materials";
import { Mesh } from "@danielsimonjr/fourjs/render";

const path = new Path().moveTo(0, 0).lineTo(2, 0).lineTo(2, 1).close();
const stroke = new PathStrokeSegments(path, 0.1);
const ink = new UnlitMaterial({ color: [1, 0, 0, 1] });
const meshes = stroke.segments.map(({ geometry }) => new Mesh(geometry, ink));
const before = meshes.map((mesh) => mesh.geometry.version);

stroke.setEndpoint(1, 3, 1);
const changed = meshes.map((mesh, id) => mesh.geometry.version !== before[id]);
// changed is [false, true, true]. The original Path remains unchanged.

// Once the meshes have left the scene, release their shared resources.
stroke.dispose();
ink.dispose();
```

Use an opaque material because the round caps overlap at joins. For continuous
dashes, translucent strokes or fills, tessellate the whole path. Only lines and
Bézier curves accept endpoint edits. An edge reduced to zero length keeps its
ID and can be extended again.

Run `bun run build` and `bun run publish-names:test` from the repository root
to compile and run this example against an isolated copy of the staged packages.

## Choosing between path filling and polygon triangulation

Use `path.fillRings(tolerance)` when the fill rule determines the painted
region. A bowtie has two painted lobes. A pentagram paints its centre under
`nonzero` and leaves a hole under `even-odd`. A consistent turn direction at
each corner does not establish convexity. The shortcut also requires one
complete turn around the ring.

Pass each resulting region separately to `triangulatePolygon(outline, holes)`.
For direct polygon input, supply simple rings with finite coordinates, at
least three distinct vertices and nonzero area. Holes must lie strictly inside
the outline, without nesting or touching one another. Either winding works.
The final point may repeat the first. Returned indices address the original
outline followed by each hole in order.

Filling and triangulation have separate work limits. [Spatial filtering](benchmarks/fill-sweep.md) can
reduce computation while keeping the same logical pair charges. For
document-wide limits on authored points, see the [scene reader
options](../../docs/guides/security-and-untrusted-content.md#limiting-live-nodes-and-authored-points).

## Dashed paths

`dashedLineGeometry(points, { dashSize, gapSize, offset, scale })` returns native line geometry. The pattern follows local 3D distance through corners. Use `closed` to include the closing edge or `segments` to restart the pattern at each independent pair.

## Crease-angle normals

`creasedNormalsGeometry(mesh, angle)` rebuilds base normals with an angular
smoothing threshold in radians. Coincident triangle corners can share shading
across UV seams. The default threshold is 60 degrees, and zero gives flat
shading. To smooth imported seams with slightly different positions, pass a
third argument in local units such as `creasedNormalsGeometry(mesh, angle, 0.01)`.
This groups coordinates using the same truncation grid as r187 at cell size
0.01. Zero selects exact position matching. The output owns its expanded
attribute streams.

## UV layout inspection

`uvLayoutSvg(geometry, options)` exports a texture-coordinate diagram with triangle outlines, face numbers and vertex IDs. Select either UV channel and an integer tile, or disable labels to view dense meshes.

## Projecting decals

`decalGeometry` clips base mesh triangles to an oriented projector and returns a world-space triangle mesh. Attach the decal mesh to a world-space root with an identity transform. A negative width or height mirrors its projected UVs. The output includes interpolated normals when the source supplies them.

```ts
const decal = new Mesh(
  decalGeometry(source.geometry, {
    worldMatrix: resolveWorldTransform(source),
    position: hit.point,
    orientation: projectorRotation,
    size: { x: 0.5, y: 0.5, z: 0.1 },
  }),
  decalMaterial,
);
scene.add(decal);
```

## Utah teapot

`teapotGeometry(options)` tessellates the 32 bicubic patches of the Utah teapot. Select body, lid, and bottom independently, adjust edge subdivisions, or use the original taller proportions with `blinn: false`. The mesh includes analytic normals and independent UVs for each patch.

## Beveled extrusions

Calling `extrudeGeometry()` creates a beveled unit-square extrusion centered on the origin.
Linear extrusion accepts any finite signed depth. A zero bevel thickness keeps the bevel rings coplanar. Normalized wall V follows cumulative axial travel when the layers reverse direction.

`extrudeGeometry({ shape, holes, depth, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.1, bevelSegments: 3, steps: 2 })` adds rounded bands to both ends of a centered extrusion. The cap contour uses `bevelOffset`; the body uses `bevelOffset + bevelSize`. A positive offset expands the outer outline and narrows its holes. Dimensions must leave space between contours, and offset edges must retain their direction. The default straight extrusion has one body step and square ends.

`applyExtrusionUVs(geometry, mapper)` returns a separate mesh. The mapper receives the surface kind (cap or wall) and the three triangle positions, and returns a UV for each corner. Shared edges can use different UVs on adjacent triangles.

## What's here

- Pass a material array to `Mesh` or `Renderable` and call `geometry.addGroup(start, count, materialIndex)` for each draw. Indexed geometry measures intervals in indices, and non-indexed geometry measures them in vertices. `setDrawRange(start, count)` intersects every group. Overlapping groups issue independent draws, while gaps and unavailable material slots contribute no geometry. A single material draws the whole selected range.
- **`BufferGeometry`** — positions, optional normals, index (`GeometryIndexArray`), draw mode (`GeometryDrawMode`, including `"lines"`), and bounds (`GeometryBounds`).
- **PLY export** — `exportPly(meshes, format)` writes indexed or unindexed triangles, or point clouds, with optional affine transforms, normals, UVs, and vertex colors. The default format is `"ascii"`. Choose `"binary_little_endian"` or `"binary_big_endian"` for binary output. By default, RGB uses sRGB bytes and alpha uses linear bytes.
- **Box factories** — `boxGeometry` builds the standard six quads. `segmentedBoxGeometry` accepts `widthSegments`, `heightSegments` and `depthSegments` (positive integers, default 1). Material slots follow +X, −X, +Y, −Y, +Z, −Z.
- **2D primitive factories** — `planeGeometry`, `circleGeometry2D`, `polygonGeometry2D`, each with an options type.
- `shapeGeometry({ outline, holes })` builds a lit planar shape with +Z normals and XY texture coordinates. Pass an array of shapes to assign each surface its own material group. Call `shapeGeometry()` to create a unit-width triangle.
- **3D primitive factories** — `sphereGeometry`, `cylinderGeometry`, `coneGeometry`, `capsuleGeometry`, `torusGeometry`, `latheGeometry`, `tubeGeometry`, `extrudeGeometry`, `heightFieldGeometry`. Pass `holes` to `extrudeGeometry` to cut openings through its end caps and build their interior walls.
- **Camera frustum guides** — `new CameraFrustumGeometry(camera.inverseProjectionMatrix)` shows the local clip volume and up direction. Attach the line mesh to the camera and call `updateProjection` after changing its lens. Set `depthRange` for zero-to-one projections and `farDistance` for an infinite far plane.
- **Wide 3D lines** — `wideLineGeometry(points, { clipFromLocal, viewportWidth, viewportHeight, width })` converts a polyline to native triangles at a constant pixel width. Supply the active projection × view × world matrix and rebuild when it changes. Solid polylines default to round endcaps (`cap: "round"`); independent segments and `pathUvs` (dashed) strokes stay square, matching r187 Line2 which discards the cap region when dashed. Supports closed loops and bounded miter joins. Set `pathUvs: true` for cumulative local distance in UV.x and a 0–1 coordinate across the stroke in UV.y. Distance continues through clipping and excludes gaps between independent pairs.
- **`Path`** (§51) — the six segment kinds, a fluent builder, flatten / subdivide / simplify / reverse / transform, length and point/tangent/normal evaluation, closest-point queries, `fillRings` for the two fill rules, and flatten-then-clip Booleans (`booleanOp` / `union` / `intersect` / `subtract` / `xor`).
- **Convex hulls** — `new ConvexHull(points)` snapshots a 3D point cloud, exposes its outward-facing triangles, and tests point containment. `convexGeometry(points)` or `convexGeometry(hull)` creates a flat-shaded triangle mesh. The input must span three dimensions. Hull construction and containment use double precision. Mesh attributes use 32-bit floats.
- **Tessellation** (§52) — `triangulatePolygon` (ear clipping with bridged holes) behind the `PolygonTessellator` seam, and `expandStroke`, which widens polylines into §58's stroke band: alignment, butt/round/square caps, miter/round/bevel joins with a miter limit, and dashes with a phase offset. `Path.polylines` is the flattening it takes, closedness and all.
- **SVG path data** (§50) — `parseSvgPathData` reads a `d` attribute into a `Path`, `formatSvgPathData` writes one back out (optional `{ precision }` is opt-in; the default stays `String(value)`). Coordinates are transcribed verbatim: SVG's Y-down user space is **not** flipped, because the transform that would land it in a Y-up world needs the document's `viewBox`. See the module header for the whole argument and the one-line correction.
- **SVG documents** (§50) — `parseSvgDocument` tokenizes `<svg>` markup in-process (no `DOMParser`): `svg` / `g` / `path` / `rect` / `circle` / `ellipse` / `line` / `polyline` / `polygon`, plus `viewBox`, `transform`, `fill`, `stroke`, and `fill-rule`. `<!DOCTYPE` and external entities are refused (§96).

_Corrected 2026-08-09 (gap `R-26`): this section listed only `BufferGeometry` and "`boxGeometry`, `planeGeometry`, and `circleGeometry2D`", and the section below said the path model and tessellation were "staged / not yet implemented". Both shipped — tessellation on 2026-08-09 (`R-25`), the path model the same day (`R-24`), and the SVG bridge with this change._

Store absolute tangent directions as three floats per vertex in `tangents1` and in each additional morph target's `tangents` array. All poses share the base tangent's handedness. CPU skinning blends these directions in bind space before applying the joint palette.

## Instance attribute ordering

`sortInstanceAttributes(source, compare)` returns a stable permutation and copies each instance’s transform, color and custom attribute tuples into the same order. The comparator receives original indices and the returned `order` maps sorted entries back to them. For preallocated draws, pass the active `count` and total `capacity`. Sorting preserves inactive records for later reuse.

## Mesh simplification

`unwrapUVs(geometry, options)` returns independent indexed geometry in `atlas.meshes[0].geometry`. The default lightmap goes into `uvs1`, preserving the primary UVs. Supply an array of `{ geometry, positions?, transform? }` to measure several meshes in one world-space atlas. `unwrapMeshUVs(root, options)` from the umbrella package applies this operation to triangle meshes in a scene hierarchy using their current skin and morph poses. Inputs keep their original geometry when padding prevents a fit.

Choose `mode: "normal"` for least-squares conformal charts, `useInputUVs: true` to retain usable input islands, and `respectUVSeams: true` to treat discontinuities as chart boundaries. Chart rectangles are in pixels; UVs are normalized. The default atlas resolution is 1024 with four pixels of padding. A requested texel density that exceeds the atlas is reduced to fit. The result maps output vertices to their source indices, marks excluded faces with chart ID −1, and reports tiny and excluded triangles. All vertex and morph streams are remapped through seams. When replacing primary UVs on a normal-mapped material, recompute its tangent frame for the new parameterization.

Overlap checks sweep temporary triangle bounds along a coordinate axis or across the longest edge. They preserve face order and use the same strict interior test for touching or overlapping bounds. See the [UV overlap measurements](benchmarks/README.md) for candidate counts and timing on narrow charts.

`splitMeshEdges(source, cutoffAngle, keepNormals = true, weldTolerance = 1e-4)` retains indexed triangles and duplicates only vertices whose incident faces form separate shading groups. The cutoff angle is in radians. Nonindexed input first welds matching vertex streams using the r187 attribute grid. Set `weldTolerance` to zero for exact matches. Distinct UV or other attribute cells retain their seams. When rebuilding all base normals, welding disregards the old base normals. Base normals on split vertices are area-weighted. Unaffected vertices keep their authored normals unless `keepNormals` is false. Meshes without a normal stream retain that layout. Triangle order and all UV, skin, tangent and absolute morph streams are preserved.

`simplifyGeometry(source, targetTriangles)` returns an independent indexed mesh for a lower level of detail. It ranks edge collapses by the error against original face planes, edge length, and changes in normals, both UV sets, color and skinning. Each retained vertex keeps its original base, skin and morph attributes. Nonindexed triangles first weld vertices with identical attributes.

The builder preserves open boundary vertices, coincident indexed seams, and creases over 60 degrees. It rejects collapses that close a hole, duplicate a face or rotate a surviving face by over 60 degrees. These constraints can leave more triangles than requested. Zero-area triangles are removed. The topology and geometric checks use the base pose. Animated deformation and intersections between distant surfaces require application-specific verification.

## Staged / not yet implemented

- **Offset paths** — §51's remaining staged operation. The offset now has §58's join model (`expandStroke`, gap `R-16`) but is a different output — a `Path`, not triangles.
- **Anti-alias fringe generation** — §52's remaining half. A fringe is a second band carrying a coverage ramp, and a ramp needs a per-vertex coverage attribute no §57 pipeline reads: it is a pipeline decision, and it lands with the `ShapeMaterial` packet that owns that pipeline.
- **Curve-arrangement Booleans** — `booleanOp` flattens first; a Bentley–Ottmann pass on the live segments is still the packet §52 wants for self-intersections.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/geometry`; publishes as `@danielsimonjr/fourjs-geometry`.

Use `setAxesColors(geometry, xColor, yColor, zColor)` to recolor an existing axes guide in place. Each color is a linear RGB triple.

Use `axesGeometry()`, `gridGeometry()` or `polarGridGeometry()` with
`new UnlitMaterial({ vertexColors: true })` on a native mesh to display
coordinate guides. The grids lie in the XZ plane and accept linear RGB colors.

`exportGeometryGlb` writes one unskinned mesh. To preserve a scene subtree's
geometry, node names, local transforms, shared meshes and morph weights, use
`exportMeshSceneGlb(root)` from `fourJS`. This geometry export uses the glTF
default material. Pass `{ materials: true }` to include untextured standard-material color, opacity, metallic and roughness factors, emission and IOR.

Use `exportAsciiStl(meshes, name)` or `exportBinaryStl(meshes)` to write the transformed triangles of one or more native meshes. Both encodings derive facet normals from the emitted winding.

Pass `{ cameras: true }` to include native perspective or centered orthographic cameras, including subtrees containing only cameras. Fixed aspect ratios and finite far planes are preserved. An automatic aspect ratio or infinite perspective far plane is omitted so the viewer applies the glTF default. Clear camera tiles before export. A scaled native camera must use `ignoreViewScale` to match glTF's camera transform semantics.

Pass `{ lights: true }` to export directional, point and spot lights through `KHR_lights_punctual`. The exporter retains linear RGB, intensity, local transforms and spot cone angles. A native range of zero produces an unbounded glTF light. Shadow-map settings and hemisphere illumination are engine-specific and are omitted.

GLB hierarchy export supports skinned mesh nodes. Each skin retains joint order, inverse bind matrices and the mesh's bind-pose joint and weight streams. Multiple mesh nodes may share one palette.

`cylinderGeometry` accepts independent `radiusBottom` and `radiusTop` values, each defaulting to `radius`. Set one end to zero for an apex. Cylinders and cones accept `thetaStart` and `thetaLength` in radians, measured from +X toward +Z. A partial sweep leaves its radial sides open and caps each nonzero end with a sector unless `capped: false`.

`roundedBoxGeometry({ width, height, depth, radius, segments })` builds an indexed box with smooth cylindrical edges and spherical corners. Dimensions include the rounded surface. The six material slots follow +X, −X, +Y, −Y, +Z and −Z. Each face has its own UV chart. Pass `uvMode: "rounded"` to distribute the chart over the flat span and curved edge lengths as in r187, or keep the default planar chart.

`computeTangents(geometry)` produces a packed four-component tangent stream
from triangle positions, normals, and UVs. The fourth component gives the
bitangent sign for mirrored charts. Indexed meshes share tangent contributions
across incident faces. Assign the result to `geometry.tangents` to carry the frame through cloning, vertex remapping, affine baking, CPU skinning and GPU upload. glTF import and export reverse the handedness component to account for the native UV origin.

`MarchingCubesField(resolution)` stores a cubic Float32 field of 4–256 samples per axis. Use `sample((x, y, z) => radius ** 2 - x*x - y*y - z*z)` for a sphere centered at the origin, or `addBall(x, y, z, strength, subtract)` for reciprocal metaballs with centers in normalized [0, 1] coordinates. Negative strengths carve cavities. Use `addPlane(axis, strength, subtract)` to add a field along the low side of the X, Y or Z axis. Call `blur(intensity)` to blend each sample with its diagonal neighbors, including at the grid boundary. `extract(isolation, maxTriangles)` returns independent nonindexed triangles with outward gradient normals. The default isolation is 80 for metaballs. Pass 0 for a signed field. The default triangle budget is 100,000 and the upper limit is one million. Use `setCell(x, y, z, value)` and `getCell(x, y, z)` to edit individual samples by integer index. For animated surfaces, pass a preallocated nonindexed triangle mesh to `extractInto(geometry, isolation)`. Its position and normal buffers keep their identity, and its draw range follows the active triangle count. Supply matching UV buffers for planar coordinates and RGBA buffers for colored fields. A capacity error preserves the previous surface.
Pass `{ colors: true }` to the constructor to allocate a packed, editable linear RGB `palette`. The optional sixth argument to `addBall` is a linear RGB tuple or color object, a packed sRGB integer, or a CSS color. Without a tint, the ball's normalized coordinates supply its RGB. Overlapping balls add quintic-weighted color, including carving balls. Extraction interpolates the palette along each intersected edge and supplies native RGBA vertex colors with alpha one. Planes and blur affect only density, and `reset()` clears both grids.

Pass `{ uvs: true }` as the third argument to `extract` for texture coordinates projected from the surface X and Z positions. Set `flatShading: true` in the same options object to give each triangle a shared unit gradient normal.

Sample coordinates follow `2 * index / resolution - 1`. Leave one sample of padding on each side for central differences. A surface crossing that inner domain boundary remains open. Ambiguous cube cases use the classic marching-cubes connectivity.

Use `parametricGeometry((u, v, out) => out.set(u, v, u * v), slices, stacks)`
to build a renderable UV patch. The builder generates positions, surface normals,
texture coordinates and indexed triangles from the supplied function.

The GLB hierarchy exporter accepts named transform channels with STEP, LINEAR or CUBICSPLINE interpolation. Each animation target uses local translation, rotation and scale. Time accessors store their first and last sample and are independent of vertex buffers.

`deinterleaveGeometry(geometry)` replaces live `InterleavedStream` fields with independently editable packed attributes on that geometry. Names that referenced the same field still share one packed attribute. Other geometries can continue using the original stream. Native built-in position, normal, UV and morph arrays already use contiguous storage.

`mergeAttributes(streams)` concatenates compatible native vertex or instance attributes into independent storage. Contiguous and interleaved fields can be mixed when their scalar type, component width, normalization, input rate and semantic agree. Binary16 attributes retain their packed words.

`splitGeometryByMaterial(geometry)` extracts one independent, nonindexed geometry per active material slot. It gathers each complete primitive in draw order within its slot, including morph targets and named attributes.

`mergeGeometries(meshes)` combines compatible geometry streams in draw order. Named vertex inputs retain their storage type, component width, normalization and external semantic. Each source must supply matching named inputs. Instance inputs must also have the same values across all sources, since a merged draw reads one shared stream per instance. Pass `true` as a second argument to assign one material group per source mesh, or `"preserve"` to retain each source’s material intervals within its draw span.
It offsets indices, preserves unindexed output for all-unindexed inputs, and
copies all base, skin and morph attributes. For skinned meshes, supply geometry
whose joint indices refer to the same palette.

`tessellateMesh(mesh, maxEdgeLength, maxIterations, maxTriangles)` bisects
the longest edge of each oversized triangle per pass. The output has independent
corners with interpolated UVs, colors, normals and absolute morph streams.
Skinned midpoints retain the four strongest combined joint influences.

GLB material export writes `KHR_materials_unlit` for native `UnlitMaterial` and for `StandardMaterial` with `unlit: true`. Unlit exports include the base color, its texture, and alpha settings.

Use `transformGeometry(mesh, matrix)` to bake an affine matrix into a new
geometry, including its absolute morph poses. Normals follow the inverse
transpose and become zero for singular transforms. `centerGeometry(mesh)`
shifts the base bounding-box center to the origin. Both return independent
vertex streams and preserve the source mesh.
Use `orientGeometry(mesh, target, up?)` to aim its local positive Z axis at a target relative to the geometry origin. The default up direction is positive Y.

`mergeVertices(geometry, tolerance)` creates an indexed mesh from unique
attribute tuples. Shared corners keep the first vertex in draw order.
Differences in UVs, normals, colors, skinning or morph poses preserve seams.
The default quantization step is 0.0001. Use zero for exact matching.
By default, values round to the nearest cell. Pass a third argument of
`true` to use r187 welding, which truncates `value / tolerance + 0.5` toward
zero and quantizes normalized custom fields after decoding. With a step of
one, this places −0.75 and zero in the same cell.

Use `TubeBrush` to record 3D paint strokes. Set its `radius` and linear RGBA `color` before each `lineTo(point)`, and lift the pen with `moveTo(point)`. `buildGeometry()` creates an independent indexed mesh with hemispherical tips. Render it with vertex colors enabled.

`loftGeometry(sections, options)` builds a surface through equal-sized 3D cross sections. Sections may change shape, position and orientation. Choose closed rings or an open ribbon with `closed`, and use `capStart` and `capEnd` for independently triangulated ends. Side UVs follow distance along and around the loft.

Use `fractureConvexHull(hull, impact, direction, { random })` for impact-driven debris. Radial planes meet at the impact point and subsequent cuts pass through fragment centroids. Set `radialPasses`, `randomPasses` and `maxFragments` to control subdivision. All inputs and returned solids use the same local coordinates.

Use `splitConvexHull(hull, plane)` to cut a convex solid into closed positive and negative pieces in local coordinates. A tangent or disjoint plane returns the original solid on its occupied side. `measureConvexHull(piece)` returns its volume and centroid for assigning uniform-density masses, and `convexGeometry(piece)` builds its shaded surface.

`hilbertGeometry(2)` draws a Hilbert curve in the XZ plane. Pass `3` for the spatial curve. `gosperGeometry(step, order)` draws a Gosper island in the XY plane. Both expose their ordered control points through `positions` and render directly as line segments.

Use `buildMeshlets(geometry)` to group nearby triangles into independently cullable draws. Each cluster gives a local bounding box and a range in the returned index buffer. The indices address the original geometry's vertex attributes. For material groups, pass `firstTriangle` and `triangleCount`. Rebuild bounds after changing positions.

Use `boxLineGeometry({ width: 6, widthSegments: 3 })` to draw a box with rectangular grids on its faces. Each grid line spans a face, and shared box edges are drawn once.

`raycastGaussianSplats(cloud, localRay)` picks the nearest Gaussian ellipsoid and returns its source index and ray parameter. The default surface lies two standard deviations from the center, with a 20% opacity threshold. Pass a ray transformed into cloud coordinates and retain its direction magnitude to preserve the original distance parameter.

`exportDraco(geometry, encoderModule)` compresses a triangle mesh or point cloud to standalone DRC bytes. Pass an initialized Google Draco encoder. Normals, UVs and colors are included when present. RGB vertex colors are encoded as sRGB and alpha stays linear. The exporter respects the geometry draw range. Supply `groups` to export selected material groups, including overlapping draws. Set `deduplicatePoints: true` to merge repeated point-cloud attribute tuples in the encoder. The `quantization` option accepts bit counts for POSITION, NORMAL, COLOR, TEX_COORD and GENERIC.

PLY export accepts named scalar vertex streams in each mesh’s `properties` map. Missing streams on other meshes default to zero. Pass `excludeAttributes` as the third argument to omit color, normal, UV or index data. Omitting indices writes triangle vertices as a point cloud.

Set `colorType` to `"ushort"`, `"float"` or `"double"` for higher precision than the default `"uchar"`. Use `excludeAttributes: ["alpha"]` for RGB-only readers. RGB uses the sRGB transfer function and alpha stays linear.

Custom PLY properties use the scalar type of the supplied typed array. Ordinary number arrays and fields with mixed types across meshes use double precision.

`buildMeshletLODs(geometry, { ratios, maxTriangles, firstTriangle, triangleCount })` builds indexed levels that share welded vertex attributes. The first ratio must be 1 and later ratios must decrease. Topology and attribute seams can limit simplification. Each level records source triangle IDs, a local-space displacement bound, and spatial clusters with bounding spheres and optional backface cones. Dispose the returned geometry after its last user.

Pass `planeSurface`, `kleinSurface`, `mobiusSurface`, or `mobiusTubeSurface` directly to `parametricGeometry` to generate a subdivided surface with normals and UVs.

## Named shader attributes

Use `BufferGeometry.setAttribute` to attach packed scalar or vector data to a mesh. Each vertex stream has one entry per position. An instance stream advances once per copy of the geometry. A shader with several instance streams draws as many copies as its shortest stream contains.

```ts
import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";

const geometry = new BufferGeometry({
  positions: new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]),
});
const weight = new BufferAttribute(new Uint8Array([0, 128, 255]), 1, true);
geometry.setAttribute("weight", weight);
geometry.setAttribute(
  "shift",
  new BufferAttribute(
    new Float32Array([-1, 0, 0, 1, 0, 0]),
    3,
    false,
    "instance",
  ),
);
const shader = new NodeMaterialBuilder();
shader.output.color = shader.vec4(
  shader.customAttribute("weight", "float"),
  0,
  0,
  1,
);
shader.output.positionOffset = shader.customAttribute(
  "shift",
  "vec3",
  "instance",
);
const material = shader.build();
```

The normalization flag maps unsigned integers to [0, 1] and signed integers to [-1, 1]. Float32 storage passes through unchanged. After editing a stream in place, assign `weight.needsUpdate = true` or call `weight.markDirty()` to upload its new contents on the next draw. Missing streams and mismatched declarations suppress that draw.

`Float16BufferAttribute` accepts packed binary16 words in a `Uint16Array`. Component getters decode them, and `setX/Y/Z/W`, `setXY`, `setXYZ`, and `setXYZW` encode edits and invalidate GPU uploads. Direct word edits require `needsUpdate = true`. Cloning preserves packed storage and the vertex or instance rate. WebGL2 consumes unnormalized half-float words directly. WebGPU expands the stream to its portable float vertex layout. GLB export converts half-float vertex components to FLOAT accessors.

GLB export writes each named vertex-rate `BufferAttribute` as an application semantic with an underscore prefix. Imported attributes retain their original `semantic` through geometry cloning. `instantiateGltf` strips the first underscore for shader access and assigns collision-free names such as `gltfAttribute0` when a source name cannot be a native input. Use `geometry.attributes?.entries()` to inspect the native names and source semantics. glTF vertex attributes support FLOAT and signed or unsigned BYTE/SHORT components. Per-instance data uses the separate instancing extension.

### World-diameter lines

`worldWideLineGeometry(points, { width, near, viewFromLocal, perspective, dash, cap })` builds camera-specific triangles with a physical world diameter. Pass the camera view matrix multiplied by the model world matrix and its near plane. Build a mesh for each distinct view and rebuild after either transform changes. Solid paths default to round ends; dashes default to butt ends. Dash size, gap and phase use untransformed path distance. Physical width is independent of model scale and viewport resolution.

### OBJ, PLY and STL draw intervals

All three exporters intersect each submitted draw with the geometry’s `drawRange` and discard an incomplete trailing primitive. A scalar scene material submits one interval. With an array of materials, the scene exporters visit geometry groups in authored order, skip missing material slots and emit overlapping primitives once per submitted group.

For a direct OBJ export, pass an array of names as `ObjMesh.material` to emit the corresponding `usemtl` records. For direct PLY and STL exports, pass the selected `GeometryGroup` records as `groups`. PLY writes the local slot number as a per-face unsigned `material_index`; the native loader returns one `materialIndices` entry per decoded triangle. Binary and ASCII STL carry the submitted facets without material assignments.

`BufferAttribute.getComponent(index, component)` and `getX/Y/Z/W(index)` decode individual scalars with the stream's integer normalization. Spatial queries can use these readers directly on packed positions.

Use `packUnsignedNormals(normals, "cartesian" | "angles")` for Three.js DEFAULT byte triples or ANGLES word pairs. Both take unit directions. `unpackUnsignedNormals` restores unit vectors. For zero normals, use `packOctNormals`. `quantizeUvs` uses a fixed signed-unit range for UVs within [-1, 1] and fits each axis separately for tiled coordinates. Decode either result with `dequantizeAttribute`.

`mergeGroups(geometry)` consolidates material groups into one indexed range per material. It retains overlapping draws and all vertex streams. It applies the current draw range before reordering the indices and resets that range to cover the result.

`await simplifyGeometryByVertexCount(mesh, removeCount)` implements the r187 `SimplifyModifier` vertex-removal budget. It welds nonindexed triangles and weights normals and UVs during edge selection. The edge collapse is ported from meshoptimizer 1.3 ([license](MESHOPTIMIZER-LICENSE)) and needs no WebAssembly. Position matching follows [meshoptimizer 1.3's `PositionHasher`](https://github.com/zeux/meshoptimizer/blob/v1.3/src/simplifier.cpp), so coordinates that differ only by the sign of zero remain coincident. If an in-place edit introduces a NaN or infinite coordinate, simplification rejects with a `RangeError` before remapping that position. This check includes unused vertices of an indexed mesh with a nonempty draw. The returned indexed mesh drops unused vertices and compacts its built-in and named vertex streams together. Mesh topology can limit the achievable reduction. The modifier treats the full triangle stream as one mesh, as r187 does. Use `simplifyGeometry(mesh, targetTriangles)` for the native boundary-preserving triangle-budget algorithm.

### Weighted surface sampling

Pass a vertex attribute name as the third argument to `new MeshSurfaceSampler(geometry, random, "density")` to bias sampling by its decoded first component. Each triangle contributes its area times the mean density at its vertices. Mark the attribute dirty after editing its storage. The next sample refreshes the distribution. External per-vertex weight arrays are also supported via the same argument and require an explicit `rebuild()` after edits.

Call `sampler.setWeights("density")` to switch streams or `sampler.setWeights()` to restore area-only sampling. Both rebuild the distribution immediately. Use `sampler.setRandomGenerator(random)` to restart a reproducible sequence while reusing the current distribution.

## Three.js BufferGeometry JSON

`parseThreeBufferGeometry(await assets.load(url, jsonLoader))` returns a native `geometry`, its authored name, UUID, user data, optional bounding sphere and instance count. For a standalone line or point geometry, pass `{ mode: "lines" }` or `{ mode: "points" }`. Three stores primitive topology on the scene object. Native culling continues to compute bounds from the imported geometry.

The reader accepts explicit attribute data, including packed and interleaved buffers, normalized integer attributes, material groups, up to four position/normal/tangent morphs, and custom vertex and instance attributes. Instance divisors expand into individual rows. Custom keys that cannot serve as native shader identifiers retain the original key in the attribute's `semantic`. `maximumDecodedBytes` bounds cumulative typed-array allocations, including expansion.

Parameter-only shapes such as an unmodified Three `BoxGeometry` require the corresponding shape constructor. This reader accepts Float32 and signed/unsigned 8-, 16- and 32-bit integer attributes with one to four components. Serialized `Uint8ClampedArray` values load into native `Uint8Array` storage. Subsequent raw writes follow native unsigned-byte semantics. GPU-specific attribute type hints remain outside the exchange surface. Geometry JSON does not serialize the draw range. Native instance placement and the number of submitted instances are selected by the application.

WebGL2 accepts per-stream allocation hints such as `setWebglGeometryUsage(geometry, { positions: gl.STREAM_DRAW })`. Call the helper once before first upload. The fifth argument of `BufferAttribute` sets the hint for a named stream. Explicit hints apply to each new data store, including rotating buffers. Without a hint, base vertex buffers start with `STATIC_DRAW` and use `DYNAMIC_DRAW` after ring promotion. Read and copy hints describe intended use only. They initiate no data transfers and have no effect on WebGPU.

The JSON reader preserves WebGL2 usage on base vertex streams and named attributes, including interleaved input. The shared UV allocation prefers the first UV set’s hint. Morph streams use automatic allocation. Three omits index usage from geometry JSON, so set index hints on native geometry with `setWebglGeometryUsage(geometry, { indices: gl.STATIC_DRAW })`.

`samplePathContours(path, divisions)` returns one polyline for each drawable subpath with fixed curve subdivisions. Lines contribute endpoints, Bézier segments use the specified count, and elliptical arcs use twice that count. `appendPathSpline(path, knots)` extends a path through 2D points using a uniform Catmull–Rom curve expressed as editable cubic Bézier segments. Both helpers use the native `Path` format, including curved outlines and holes. For a filled shape use `path.fillRings(tolerance)` to obtain its outlines and associated holes under the path’s fill rule.

`setAttributeElement` writes decoded components into a named stream. `copyAttributeElement` copies raw stored components. `transformAttribute` applies a matrix to texture coordinates, points, directions or normals and publishes the changes to renderer caches.

`InterleavedStream(array, stride, rate, instancesPerRecord)` shares authored vertex or instance records across named geometry fields. Bind `stream.field(offset, width, normalized)` using `setAttribute`. Strides and offsets are in scalar components. Direct packed-array edits publish through `stream.markDirty(firstRecord, recordCount)`; field setters publish automatically. The existing native GPU paths receive tightly packed field buffers, and a repeated instance record updates every affected draw instance.

After editing selected scalar components in a named buffer attribute, call `markAttributeRangesDirty(attribute, [{start, count}])`. Each renderer applies the update relative to its own cached revision. A renderer that missed an edit refreshes the whole stream on its next draw. Assign `attribute.onUpload` to observe completed transfers, including first allocation and subsequent updates.

`placeForest(terrain, options)` produces column-major instance matrices, culling positions and jitter, and regional color weights for a seeded terrain patch. Terrain supplies a square extent, altitude range, sampled height and upward slope. The canopy builder `forestCanopyGeometry(options)` generates the matching indexed crowns, dome normals and per-vertex `ao` height. The caller chooses shading and camera-distance culling and owns the generated geometry.

`generateTerrain(options)` bakes an indexed Y-up mountain grid with seeded domain warping, gradient-damped octaves and thermal erosion. It returns geometry, heights, min/max elevation, and clamped `sampleHeight(x,z)` and `sampleSlope(x,z)` queries compatible with `placeForest`. Materials are caller-supplied. Dispose the geometry when finished.

`generateCity(options)` returns the block grid, per-lot building seeds and façade dimensions, tower boxes and column-major proxy transforms, sidewalk matrices and placements for streetlights, signals, bins, benches, hydrants, trees, pedestrians and cars. Cars include their paint colors. The box proxy matches the upstream GI proxy; applications supply detailed building, furniture and road assets.

### Roller coaster scenery

Pass a curve with arc-length `getPointAt` and unit `getTangentAt` samples to `rollerCoasterTrackGeometry` and `rollerCoasterSupportsGeometry`. Both take a division count. `rollerCoasterShadowGeometry` needs only point samples and projects the ribbon onto the ground plane. `rollerCoasterSkyGeometry(random)` creates seeded cloud quads. `rollerCoasterTreesGeometry(groundHeight, random)` plants trees on terrain hits returned by the caller.

### Local sculpt topology

`subdivideSculptGeometry(mesh, center, radius, maxEdgeLength, maxTriangles?)` refines indexed triangles intersecting a local-space brush sphere. Longest-edge bisection shares each curved midpoint across incident faces, including neighbors outside the brush, to close cracks. Endpoint normals determine signed midpoint displacement. The existing one-ring vertices then relax tangentially from a shared position snapshot. Midpoints interpolate native UV, color, skin, tangent and morph streams. The optional triangle budget defaults to one million. Named instance attributes are copied. Subdividing named vertex inputs requires an application-specific interpolation policy and raises an error.

`decimateSculptGeometry(mesh, center, radius, minEdgeLength)` selects short edges using incident triangle centroids. The detail threshold tapers between the brush radius and √2 times that radius. A surviving vertex moves to the neighbor mean projected onto its tangent plane, subject to the native simplifier’s boundary and topology checks. Surviving vertices keep their built-in and named attributes. Both operations return independent geometry, preserve triangle-aligned material groups and require a full indexed triangle draw. Decimation requires nondegenerate triangles. Existing base normals are recomputed after an edit. Native quadric candidate ordering and seam protection can produce different collapse sequences on complex meshes. [Reference comparisons](tests/sculpt-topology.test.ts)

### Sculpt strokes

Use `sculptGeometry(mesh, center, radius, stroke)` to deform vertices inside a local-space sphere. Pass a local eye-to-surface direction as the fifth argument to affect only front-facing or grazing vertices. Use `selectSculptSurface` to inspect the selected indices, center and average normal before editing. A drag stroke takes an `offset` vector. A brush stroke takes a unit `normal` and signed `strength` to raise or lower the surface along that direction. A crease pinches toward the stroke center while its signed strength raises or lowers the ridge. Flatten takes a unit normal and a `planePoint`, with the sign of the strength selecting the side to flatten. Inflate strokes move each vertex along its own normal and generate missing normals from the surface. Inflate, pinch and scale strokes take a signed `strength`. Smooth strokes average adjacent vertices from a single pre-stroke snapshot and follow boundary neighbors at open edges. The operation refreshes normals when positions change and returns the number of edited vertices.

Use `extrudeGeometry({ shapes: [{ outline, holes }, { outline: otherOutline }], depth })`
to build disconnected solids in one mesh. Each profile uses the shared extrusion options
and contributes its own cap (slot 0) and wall (slot 1) draw ranges. An empty profile
list produces an empty mesh.

Use `extrudeGeometry({ shape, holes, extrudePath, steps })` to sweep a profile along
a distance-parameterized curve such as a motion `ArcLengthPath`. Each cross-section
uses the transported normal and binormal. The path supplies the extent and suppresses
the axial bevel. Both endpoints have caps by default; pass `capped: false` to open
them. Path walls have flat triangle normals and world-projected UVs. The material
indices are 0 for caps and 1 for walls.

Use `capsuleGeometry({ heightSegments })` to subdivide the straight body independently of the two hemispherical caps.

Use `torusGeometry({ arc, thetaStart, thetaLength })` to build an open ring or a partial tube cross-section. All angles are in radians. Both sweeps default to a full turn.

Use `spherePatchGeometry({ phiStart, phiLength, thetaStart, thetaLength })` for an open spherical sector with the r187 longitude and polar-angle conventions. For example, `{ phiLength: Math.PI, thetaLength: Math.PI / 2 }` covers half the longitudes of the northern hemisphere. The texture chart runs from north to south, with half-column offsets at the poles. The existing `sphereGeometry` factory retains its south-first grid for native full-sphere meshes.

Use `extractPathShapes(path, divisions = 12)` for fixed-parameter curve sampling. It resolves nested outlines and holes under the path’s fill rule at the r187 classification resolution, then samples retained Béziers at the requested division count and elliptical arcs at twice that count. Rings omit a duplicated closing endpoint and can be passed directly to `shapeGeometry` or `extrudeGeometry({ shapes })`. For tolerance-based subdivision, use `path.fillRings(tolerance)`.

`sampleSpacedPathPoints(path, divisions = 40, { tolerance, autoClose })` samples by distance over the entire path. It includes both endpoints and uses the native path's cached arc-length approximation at the requested flattening tolerance. Set `autoClose` to append the first point again.

`appendRelativePathEllipse(path, { x, y, radiusX, radiusY, rotation, startAngle, endAngle, clockwise })` offsets the ellipse center from the current path point. Omit `radiusY` for a circle. A prior drawn segment connects to the arc start. A path containing only a move starts drawing at the arc. The signed sweep wraps to one turn using r187 ellipse semantics.

`serializeThreePath(path)` writes editable r187 Path JSON, including lines, quadratic and cubic Béziers, elliptical arcs, closing edges and the current point. `serializeThreeShape(uuid, outline, holes)` writes a Shape record for one solid with explicit hole paths. Three.js can reconstruct these with `Path.fromJSON` and `Shape.fromJSON`. A serialized Path retains each curve's start point after a move. Use separate Shape records for disconnected solids.

For straight extrusions, `depthOrigin: "start"` places the body from Z=0 to `depth`, with bevels extending beyond both ends. `linearUVs: "world"` projects XY on caps and the dominant horizontal edge coordinate against 1−Z on walls. The options are independent. The defaults are a centered body and normalized UVs. Curved sweeps follow their path and already use world-projected UVs.

Set `extrudePath.closed` on a closed 3D curve to distribute residual orientation twist around the loop. This aligns asymmetric outlines and holes at the seam. The `capped` option still controls cap generation.

`signedContourArea(points)` measures a closed XY contour in squared coordinate units. Counterclockwise contours have positive area. `isContourClockwise(points)` tests for negative area. Both accept open or explicitly closed point arrays. Self-intersecting contours yield algebraic signed area.

`expandStroke(..., { lineJoin: "miter-clip", miterLimit, ... })` truncates the outer miter when its length exceeds the limit. Both turn directions retain the clipped face. The r187 SVGLoader reference emits degenerate triangles on one turn direction in the clipped case, so the mirrored test uses the reflected silhouette of its nondegenerate turn.

Each entry in `parseSvgDocument(svg).paths` exposes `strokeStyle` with inherited stroke width, cap, join and miter limit from SVG presentation attributes. Widths in user units, px, in, cm, mm, pt and pc follow r187’s default 90 DPI and transform scale. To tessellate a painted path with positive width, call `expandStroke(path.polylines(tolerance), { ...strokeStyle, tolerance })`. Skip unpainted and zero-width strokes.

Inline `style` declarations on SVG elements and groups override matching presentation attributes for fill, stroke, fill rule, stroke width, caps, joins, miter limit and display. Children inherit the resolved presentation. Inline declarations support local `!important` priority. Embedded stylesheets match simple class and ID selectors, including comma-separated lists in document order. Class names apply in the element’s authored order, then its ID, then inline declarations. Rules can appear in nested definitions. Complex selectors and conditional rules remain outside this parser.

Local `<use>` references instantiate shapes, groups and symbols in document order, including nested and forward references. Instances inherit paint from the use element and apply its x/y translation and transform. Cyclic edges are skipped. Aggregate expanded source size follows `maximumTextLength`. External references and symbol viewport resizing remain unsupported.

For local linear and radial gradient paints, call `svgGradientPaint(document.gradients, entry.fill)` or pass the stroke paint string. It returns the resolved gradient coordinates, sorted color/opacity stops, spread method, units and transform. Definitions can inherit stops and attributes through forward fragment references. This import supplies paint data for a renderer; it does not bake gradient textures.

## Authored morph bounds

Use `computeMorphBoundingBox(mesh, box)` or `computeMorphBoundingSphere(mesh, sphere)` to enclose a mesh's base positions and all authored absolute position targets in local space. The sphere uses the combined box midpoint and the greatest vertex distance. These bounds cover convex blends of the poses. Extrapolated or additive weights can exceed them. Both functions reuse the supplied output.

SVG rectangles preserve authored `rx` and `ry` as cubic corners. Either radius supplies the missing one. Shape coordinates and dimensions accept `px`, `in`, `cm`, `mm`, `pt` and `pc` using SVGLoader’s default 90 DPI. Set `defaultDPI` and `defaultUnit` on `parseSvgDocument()` to import physical lengths into another unit system. Unitless primitive and polygon coordinates count as pixels, while authored path commands retain their document coordinates, matching r187.

SVG transform lists support `skewX(angle)` and `skewY(angle)` in degrees on elements, groups, and gradients. They compose in authored order with translation, rotation, scale and matrix transforms.

`capsuleGeometry({ uvLayout: "arc-length" })` maps V by distance along both hemispheres and the cylinder, with r187’s half-segment U offset at each pole. The default `"rings"` layout spaces V uniformly by row. A zero or negative body height produces adjoining hemispheres.

`curveTubeGeometry(curve, options)` sweeps a circle along a curve with `getPointAt(fraction)` and `getTangentAt(fraction)`. It transports frames from the supplied tangents, including twist correction for `closed: true`. U runs along the path and V around each ring. The defaults are 64 axial segments, eight radial segments and radius one.

### Shape and extrusion input coverage

`shapeGeometry` accepts a sampled outline with holes or an array of these profiles. It emits indexed, positive-Z triangles with XY texture coordinates and a material group per array entry. A repeated closing endpoint is removed from each ring before the index offsets are computed. For authored curves, sample the paths with `extractPathShapes(path, curveSegments)`. The shape comparisons cover a concave triangulation separately from the closed multi-profile and hole vertex streams. Equivalent surfaces can use different triangle diagonals.

`extrudeGeometry` accepts the same profiles with depth, steps, bevel segments, thickness, size and offset, or a framed path. Adjacent overlapping contour samples are merged using r187’s coordinate-relative tolerance before bevel and side-wall construction. Cap and wall materials use slots 0 and 1. The indexed native builder can place the groups at different offsets from the expanded r187 triangle stream. Use `depthOrigin: "start"` and `linearUVs: "world"` for r187-style linear coordinates. For flat fills, a single exactly retraced bridge can encode a hole when the two rings have opposite windings. Same-winding lobes without holes can share a vertex when their bounding boxes intersect only at that point. Arbitrary crossing contours and bevel offsets that collapse a hole are rejected. The differential fixtures cover simple and holed outlines, signed depths, coplanar bevels and sampled paths; they do not establish matching output for every intersecting contour or every curve.

The r187 bow-tie fixture produces one triangle and omits one of the two lobes. A square hole of width one produces 16 zero-area triangles at bevel size 0.5. At size 0.6 its four bevel corner segments intersect at a common interior point. The native extrusion validates the hole before emitting the bevel. [Flat contour comparisons](tests/shape-geometry.test.mjs) · [Bevel collapse comparisons](tests/multi-extrude.test.mjs)

`setMorphColorTargets(geometry, targets, relative)` attaches up to four RGB or RGBA vertex-color poses. Each target must match the base vertex count and the other targets' channel count. Pass `true` as the third argument when the stored components are color deltas. `parseThreeBufferGeometry` preserves RGB or RGBA color morphs, including normalized integer storage and the source geometry's relative flag. Cloning and deindexing keep the color targets aligned with their vertices.
