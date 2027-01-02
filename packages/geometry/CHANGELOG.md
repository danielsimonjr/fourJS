# @fourjs/geometry

## 0.6.0

### Minor Changes

- 3929d7f: Expose native contour grouping for sampled paths. Add typed curves, paths, shape helpers, buffer attributes and animation interpolants to the opt-in compatibility entry points.
- ed2da1b: Expose fourteen geometry utilities for merging, interleaving, welding, normals, remapping, and posed attributes. Offer compatibility quantization as an opt-in for native welding.
- ed2da1b: Export `marchingCubesCases` from `@fourjs/geometry` and add 14 native-backed `three/addons/*` routes: `objects/Sky`, `objects/GroundedSkybox`, `objects/ShadowMesh`, `objects/Lensflare`, `objects/MarchingCubes`, `helpers/PositionalAudioHelper`, `helpers/AnimationPathHelper`, `helpers/ViewHelper`, `utils/ColorUtils`, `utils/GeometryUtils`, `utils/CameraUtils`, `utils/SortUtils`, `utils/WorkerPool`, and `utils/unwrapUVs`.

### Patch Changes

- 53e2a9c: Reduce repeated work when loading models, filling paths and filtering environment maps.
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.5.2

### Patch Changes

- 5b7d2f5: Speed up repeated-vertex splitting, dense path fills and ear clipping while preserving work limits and output order. Document how to choose a smaller font atlas budget for uploaded fonts.

## 0.5.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1

## 0.5.0

### Minor Changes

- cd754e0: Security review fixes, second part. Several limits are new, so input beyond them now throws.

  - A scene tree may be at most `MAXIMUM_SCENE_DEPTH` (512) levels deep. `Node.add` refuses a deeper attach with `INVALID_SCENE_GRAPH`, and model loaders refuse files deeper than 504 levels before they build nodes.
  - OBJ, MTL, 3DS, LWO, COLLADA and USD loaders refuse resource references that name another origin or an absolute path unless `allowAbsoluteUris: true` is set. `composeUsd` has the same option for layer references.
  - A declared `expectedHash` is compared before the loader is given the bytes. On such a load the response has no `body` stream; read it with `arrayBuffer()`, `text()` or `json()`.
  - Path fills, triangulation, Booleans, offsets and strokes stop at a work budget and throw `GeometryWorkLimitError`. Primitive builders refuse more than `MAXIMUM_PRIMITIVE_VERTICES` vertices. `RegularPolygon` sides and `Star` points are at most `MAXIMUM_SHAPE_COUNT` (4096).
  - A light's shadow map is at most `MAXIMUM_SHADOW_MAP_SIZE` (16384) texels on an edge, the shadow atlas is held to the device's largest texture, and a grid of cascade tiles is held to 8192.
  - Bidi levels are resolved in linear time, and a paragraph no longer takes levels from the one before it. `createOpenTypeMsdfAtlas` accepts `maximumFieldWork`.
  - `loadGraph` loads at most `maximumAssets` (4096) assets. A decode worker is stopped when its load times out or is aborted, and its reply is held to `maximumBytes`.
  - New limits on values read from files: swept character `maxSlides` (64), particle trail length (255), soft body substeps (64) and iterations (256), Three track names (1024 characters), LOD levels are restored with one sort.

### Patch Changes

- 89e52d9: Arcball controls stop rotating after release when damping is nonpositive or nonfinite.
  GLB hierarchy export copies only translation, rotation and scale from a node's `trs` object.
- d07084d: Keep star polygons and repeated circuits out of the convex intersection fast path. General self-intersecting paths remain unsupported.
- 4734b27: Check the ear diagonal first during polygon triangulation to avoid unnecessary neighbor lookups. Triangle ordering, winding and work limits stay unchanged.
- 654e54c: `simplifyGeometryByVertexCount` rejects non-finite coordinates introduced by in-place edits before probing the position table. Positive and negative zero still match along seams.
- 9868dad: Keep material groups, draw ranges and instance counts when unwrapping UVs. Clip material intervals to the source draw when remapping sculpted triangles. Retain the area of small translated rings and avoid extra joins along straight strokes. Preserve a ray's starting point when it lies on a slanted convex hull face.
- fa21a21: Speed up path fills by indexing distinct vertices on large rings. Keep both regions when two rings meet at a corner. The vertex index preserves the existing pair budget and split order.
- 44b8847: Reduce repeated overlap checks and temporary storage when unwrapping UV charts with long, narrow triangles. Chart limits and intersection tolerances are unchanged.
- 075fa77: Batch removals between observed children in wide groups, reuse ordered prefix sums on wide SubD faces and skip disjoint blocks during path filling. Preserve event order, floating-point addition order and geometry work limits.
- 5cb4989: Speed up path fills with sparse crossing candidates and triangulation of large polygons. Preserve fill rules, triangle order and the existing work limits.
- Updated dependencies [cd754e0]
  - @fourjs/core@0.2.1

## 0.4.1

### Patch Changes

- 4fdcda6: Run `simplifyGeometryByVertexCount` without WebAssembly. The edge collapse is now TypeScript, ported from meshoptimizer 1.3, and returns the same meshes. `@fourjs/geometry` no longer depends on `meshoptimizer`. Applications that pass `MeshoptDecoder` to `createGltfLoader` install the package themselves, as before.

## 0.4.0

### Minor Changes

- 86bf817: Add forward geodetic conversions, cyclic Halton sampling, independently textured ground tiles and reusable animation target masks.

### Patch Changes

- 6014979: Convert Earth-fixed positions to geodetic coordinates and local tangent frames. Reject tiled ground buffers above 64 MiB before allocation. Reassigning the same animation mask now leaves playback unchanged. Use syncWithMask after editing a mask in place.
- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/core@0.2.0

## 0.3.0

### Minor Changes

- 925e39c: Add WaveDeformer to animate flexible meshes with a fixed root and a traveling wave. Reuse vertex buffers and update normals and tangents in place.

  Fix WebGPU particle rendering so textured and rotated particles use the correct instance stride and sample their maps.

## 0.2.0

### Minor Changes

- d17c6de: Export transformed native triangle meshes as named ASCII STL solids.
- 98c0907: Await material and texture extension payloads when exporting binary or standalone glTF.
- 48cc7aa: Compute local bounding boxes and spheres over base geometry and its authored morph positions.
- 4cd9f30: Update the colors of an existing axes guide without replacing its buffers.
- f5ee5a3: Render backlit dielectric surfaces with independently textured diffuse transmission and preserve KHR_materials_diffuse_transmission through glTF import and GLB export.
- c4e7f92: Add progressive bevels and axial subdivisions to centered extrusions, including concave profiles and through-holes.
- 0db4c81: Draw rectangular grids on box faces with independent subdivisions along each axis.
- 57dca7f: Visualize and update camera frusta with native line geometry for off-axis, orthographic and infinite-far lenses.
- 0fe4910: Support capsule arc-length UVs with pole offsets and zero-height cylindrical sections.
- c21cb06: Render wavelength-dependent refraction on both GPU backends and preserve KHR_materials_dispersion through glTF import and GLB export.
- 46c6e82: Support independent clearcoat strength, roughness and normal maps on WebGL and WebGPU and preserve their selected UVs and transforms through glTF import and binary scene export.
- 0e54ae5: Add roller coaster tracks, supports, shadow ribbons, seeded sky clouds and trees.
- 496bfd0: Concatenate compatible vertex or instance attributes into independent storage with mergeAttributes.
- e80d7ec: Consolidate material groups into indexed draw ranges while preserving vertex attributes and visible primitives.
- 4a62f71: Expose signed contour area and clockwise winding queries for native 2D profiles.
- 081ccc3: Build a three-dimensional convex hull from a point cloud, test point containment and generate flat-shaded triangle meshes.
- b064b13: Add encoded component writes, raw element copying, and point, direction, normal and UV transforms for named vertex and instance attributes.
- 82288f7: Support grid-based seam matching when building crease-angle normals while preserving vertex positions, UVs and material groups.
- 98bfd2c: Generate smooth normals across coincident corners with an angular crease threshold.
- bd5e2f1: Expose curveTubeGeometry to sweep native curve positions and tangents with r187 tube frames and UVs, and reuse it for Three Object geometry import.
- 6a87a93: Allow finite reversed, zero and multiple-turn angular sweeps for cylinder and cone geometry.
- e5be895: Build dashed 3D paths with distance-scaled patterns, signed offsets and closed or independent segments.
- b9f2f21: Sample the r187 default surface when constructing parametric geometry without a callback.
- 7edc094: Detach a geometry's live interleaved fields into independently editable packed attributes while retaining aliases and instance rates.
- eb88321: Generate detailed seeded skyscraper facades with native material zones, masonry, rooms and storefronts.
- 225d9ff: Support dielectric specular tint, strength and maps in glTF import, GLB export and both native GPU renderers.
- 44f78c6: Render anisotropic GGX highlights and import and export glTF KHR_materials_anisotropy factors, direction maps and rotations.
- dc8ac75: Export triangle meshes and point clouds to Draco with configurable compression and attribute quantization.
- a3e4e01: Support encoder-side point-cloud deduplication and generic attribute quantization in Draco export.
- 7f2c952: Expose index expansion for connected lines, loops, triangle strips and fans. The glTF loader uses the shared conversion.
- 9020063: Extract filled shape outlines and holes from native paths at a fixed subdivision count per curve.
- 0d00f0e: Support a start-plane depth origin and world-projected UVs on straight extrusions.
- 3afeede: Map extruded caps and walls with independent per-triangle texture coordinates.
- 7a8af19: Add binary16 named vertex and instance attributes with decoded component access, packed edits and gather operations. WebGL2 reads half-float words directly, WebGPU stages decoded inputs, and glTF export writes float accessors.
- 124694b: Generate deterministic terrain-aware forest placements and welded canopy geometry.
- 87f16bb: Pick oriented Gaussian splats using their three-dimensional covariance and opacity.
- ac5acb1: Generate seeded city lots, tower proxy transforms and street-furniture placements.
- 0298400: Bake affine transforms into mesh geometry and center base and morph positions together.
- ce45822: Honor authored geometry instance counts when drawing named instance-rate streams, including Three.js geometry JSON imports.
- bb557c0: Assign each source mesh its own material group when merging geometries.
- af34c3f: Export the submitted geometry draw range and multi-material groups as glTF primitives, keeping their authored slots, ordering, overlaps and shared vertex streams.
- d882f75: Embed PNG images, sampler settings and transformed material texture bindings in scene GLBs. Preserve image addressing and minification settings when reloading textured scenes.
- 7094a74: Export skinned meshes, shared skeletons and inverse bind matrices to GLB.
- 173194e: Export native translation, rotation, scale and morph-weight clips, including explicit cubic derivatives, to GLB.
- 2e138e1: Preserve application-defined glTF vertex attributes through loading, native geometry and grouped GLB exports, including sparse and normalized integer streams.
- fb9c997: Export several named glTF scenes in one GLB or JSON file with shared materials, geometry and textures.
- dae7faf: Preserve node extras when importing, editing and exporting glTF scenes.
- 2645d42: Preserve double-sided glTF materials on scene import and export, and honor material sides in triangle-ray and GPU ID picking, including reflected geometry.
- 60ef75d: Preserve glTF scene extras and optional extension objects during scene collection export, and select or omit the default scene.
- bbdc011: Export optional glTF mesh and texture extensions once per emitted resource.
- 225d9ff: Import, render and export KHR_materials_unlit with UV selection, vertex RGBA, embedded textures and glTF alpha modes.
- b19b5cc: Intersect forward rays with a convex hull and retrieve the nearest boundary point.
- 5aedc84: Split indexed triangle vertices at sharp shading seams while retaining authored normals on unaffected vertices and preserving per-vertex attributes and morph poses.
- 8d1a4dd: Pack mixed-type vertex attributes into aligned interleaved buffers and extract independently owned streams, and remap complete vertex records by index.
- 822b685: Render thin-film iridescence with independent strength and thickness maps, and round-trip KHR_materials_iridescence in glTF scenes.
- bb2e104: Build lit planar shapes with holes, XY texture coordinates and material groups for multiple outlines.
- 3617869: Add live interleaved geometry fields, normalized editing, per-instance repetition, record-level updates and copying.
- 4052414: Edit individual marching cubes samples and refresh an existing mesh as the isosurface grows, shrinks or disappears. Scene ray queries return per-splat ellipsoid intersections independently of the projected Gaussian mesh.
- 2a7549d: Build loft surfaces from 3D cross sections with distance-based UVs and optional concave caps.
- 3e0b73f: Tessellate long triangle edges with interpolated vertex, skin and morph data.
- 39fecb0: Extract triangle meshes with smooth gradient normals from bounded scalar grids and additive or subtractive metaball fields.
- ce7ea9b: Add axis-aligned plane contributions and diagonal blur to MarchingCubesField.
- 11ff659: Accumulate weighted metaball palettes and interpolate linear RGBA colors on marching-cubes triangles.
- 488d6c0: Generate optional projected texture coordinates and flat-shaded gradient normals on marching-cubes surfaces.
- c983f3a: Create a group of separately editable meshes from material draw groups, or layer multiple materials over a shared geometry.
- 225d9ff: Render a Charlie sheen layer on WebGL and WebGPU and round-trip Khronos glTF sheen factors and independently transformed maps.
- 9b1c69e: Combine compatible native geometry into one mesh, including indexed draws, skin and morph streams.
- d99e306: Weld matching vertices into indexed meshes while retaining skin, color, UV and morph seams.
- 8eb1dd9: Generate vertex tangent frames for indexed and unindexed triangle meshes.
- c8f265a: Unwrap static and posed triangle meshes into a shared lightmap or normal-map UV atlas with texel gutters, seam-aware remapping and conformal parameterization.
- a7b3d99: Build shared-vertex meshlet LODs with displacement bounds and submit visible clusters to native indexed renderers.
- a9010b6: Generate corner tangent frames for normal mapping using an initialized MikkTSpace implementation.
- ee3ed12: Import RGB and RGBA morph targets and blend vertex positions, normals and colors with live mesh or per-instance weights in surface shaders.
- c582e5b: Extrude independent polygon profiles and holes into one mesh while retaining each cap and wall material range.
- 707f516: Support scalar-component upload ranges and per-cache upload notifications for named vertex and instance attributes.
- 00f51e2: Sample mesh surfaces using a named vertex density stream, including packed integer and binary16 attributes.
- 15942f9: Bind typed vertex and instance attributes to surface shader graphs on WebGL and WebGPU, including normalized integer data and versioned updates.
- e8accc7: Draw indexed and non-indexed geometry intervals with public material groups and per-mesh material arrays.
- ee3ed12: Deform node material vertex inputs with the active skeleton and track prior vertex poses for motion vectors. Add a WebGPU compute skinning pass with reusable storage output.
- cbca454: Declare external MTL library paths in Wavefront OBJ exports for geometry and scene subtrees.
- 699866a: Export native mesh, line and point subtrees to Wavefront OBJ and posed triangle surfaces to STL in world coordinates.
- 076f02d: Import Three.js shape and extrusion geometry from serialized contours, holes and 3D paths. Expose native extrusion layers for shared bevel sampling.
- 225d9ff: Render dielectric absorption with green-channel thickness maps and preserve KHR_materials_volume through glTF import and GLB export.
- 6f79526: Add orientGeometry to bake a target-facing rotation into a mesh and its morph poses while preserving draw state.
- e1c9f2f: Build indexed surface meshes from a parametric UV function.
- a4f1641: Fill crossing and touching contours by §51's fill rule. `Path.fillRings` now
  builds the planar arrangement of a path whose edges cross or touch: it splits
  every edge where another edge crosses it or ends on it, keeps the pieces that
  bound a filled face, stitches them back into simple rings and groups the rings
  into regions and holes. Every crossing becomes a vertex, so §52's tessellator
  accepts the result.

  The bowtie `(0,0)-(1,1)-(0,1)-(1,0)` fills its **two lobes under both rules**
  (windings +1 and −1, and neither rule reads the sign), total area `0.5`. A
  pentagram's centre pentagon winds twice, so nonzero fills the whole star
  (`1.122570`) and even-odd leaves only its five points (`0.775677`). Two
  same-direction overlapping squares fill `7` under nonzero and `6` under
  even-odd; the opposite-direction pair is empty in the overlap under both; two
  squares sharing a vertex or an edge stay two triangulable regions totalling `2`.

  `Polygon` consequently no longer refuses a self-intersecting outline — it draws
  the fill rule's answer through `Path.fillRings`. Areas and interior points are
  asserted from the triangulated output against r187 `ShapeUtils.area` and
  `ShapePath.toShapes`, and `tests/browser/path-bowtie.spec.ts` paints the
  pentagram under both rules on WebGL 2 and probes the centre pixel.

- 6f0d953: Sweep polygon profiles and holes along arc-length curves using transported frames shared with motion and ObjectLoader.
- 88068a6: Add triangulateFringe and optional Shape2D fringeWidth for antialiased fills using a transparent vertex-colour material.
- 421c5fb: Land the §51 offset path: `Path.offset(distance, options)` returns a new `Path`
  of straight segments offset perpendicular to every subpath's direction of
  travel (positive to the right of travel, so a counter-clockwise ring grows),
  with §58's miter, bevel and round joins and the stroke band's miter-limit
  fallback, crossing corners taken at the offset lines' intersection, and §58's
  butt, round and square caps on the closed ribbon an open subpath offsets to
  (#1413a, Part of #1413). A centred unit square offset by 0.5 is the side-2
  miter square; the bevel join gives the eight-vertex ring with 0.5·√2 chamfers.
  The package test asserts the exact vertices on the CPU and pins the offset
  ring's winding on r187 `ShapeUtils.isClockWise`; the browser spec paints both
  joins' results as filled `PathShape`s on WebGL 2 and probes the pixel region
  the chamfer removes.
- 1ba42a8: Add PathStrokeSegments, an editable solid round stroke with stable per-segment geometry. Moving a line or Bézier endpoint rebuilds the affected section and any immediately dependent section.
- 4bf3175: Extrude polygon outlines with holes, including inward-facing side walls, independent perimeter UVs and perforated end caps.
- 225d9ff: Render screen-space physical transmission on WebGL and WebGPU and exchange its factors and textures through glTF.
- e883a6c: Write named PLY vertex properties and select which standard fields to export.
- 9adcc6a: Add seeded native tree branch geometry and physical bark materials with baked object-space grain.
- 0566056: Expand 3D lines into near- and far-clipped pixel-width triangle meshes with bounded miter and bevel joins.
- aa5b060: Project decals onto mesh triangles with an oriented world-space clipping box, projected texture coordinates and interpolated normals.
- ff905b1: Pack vertex positions, UVs and other float attributes into 8-bit or 16-bit components with per-axis decode parameters.

  Store vertex normals in two signed components with octahedral encoding.

- a3ff52e: Import clamped byte geometry attributes, round-trip signed and unsigned RGBA integer textures and full-precision 2D float textures in Three.js JSON, and export PLY colors with optional alpha, 16-bit integers or double precision.
- 7ea7f88: Preserve untextured physical layers, blend state and vertex usage hints in Three Object JSON. Import signed and unsigned integer byte textures and premultiplied blending on basic materials. Support explicit WebGL2 allocation hints, flat and centroid graph interpolation, and correct WebGPU render pass end timestamps.
- d430829: Append circles and rotated ellipse segments relative to the current native path point.
- eb72dc6: Support reversed zero-to-one camera projections for picking, culling, frustum guides, wide lines, planar reflections, and CPU Gaussian projection.
- d06a557: Add native EON diffuse reflection with independently transformed roughness textures on both GPU renderers and glTF import and export through KHR_materials_diffuse_roughness.
- 6e84052: Select arc-length UV charts on rounded boxes and assign materials per face.
- 79f42b3: Build native indexed rounded boxes with smooth edge and corner normals and per-face texture coordinates.
- 19a75fc: Render dielectric clearcoat with direct and environment lighting. Preserve scalar clearcoat strength and roughness when importing and exporting glTF materials.
- b5b374b: Add path-distance UVs to constant-pixel-width line geometry and a shader coverage mask for runtime dash length, gap, scale and offset.
- c3555b2: Add local brush, inflate, crease, flatten, drag, pinch, scale and smooth sculpt strokes for triangle meshes.
- 7f04afd: Support a second UV stream and independent texture-coordinate selection for all five standard material maps, including GLB import/export and masked picking and shadows.
- 98ce2db: Subdivide native boxes independently along their width, height and depth. Each face retains its material slot and full texture coordinates.
- 36ae4ac: Generate lower-detail indexed meshes with attribute-aware edge collapses while preserving chart seams, open boundaries and sharp creases.
- 6e5f54a: Allow one- and two-panel angular sectors in lathe, cylinder, cone and torus geometry.
- 7cfdece: Sort active instances within preallocated transform, color and custom attribute streams.
- eafa071: Construct planar and spatial Hilbert curves and Gosper island polylines.
- 37b60b9: Sample a native 2D path at equal arc-length intervals across joined curves and closing edges.
- 90707ed: Read packed and normalized vertex attributes directly in box bounds and indexed triangle queries. Add box bounding spheres and handle unbounded axes in plane intersection tests.
- 95cf363: Generate partial sphere meshes with longitude and latitude controls, pole-aware triangle winding and UVs.
- 68c7746: Cut convex solids by local-space planes and measure each fragment's volume and centroid.
- b03d7e9: Export a native mesh hierarchy to a standalone glTF JSON file with embedded binary data.
- caf5644: Add StorageBufferAttribute and StorageInstancedBufferAttribute, the native counterparts of the classes three/tsl exports from src/renderers/common/: count × itemSize elements of a typed-array class (default Float32Array), or a caller's typed array itself as the buffer with itemSize still applied. WebgpuRenderer.createComputeBuffer accepts an attribute option whose packed array sizes and fills the allocation, mirroring r187's renderer-side upload of a storage attribute.
- 422d8f7: Preserve submitted draw ranges, overlapping material groups and missing slots when exporting native scenes to OBJ, PLY and STL. OBJ writes group material names and PLY reads and writes per-face material indices.
- 6eaeed7: Support clipped miter stroke joins and preserve the join style in native scene serialization.
- ff773de: Bake SVG linear and radial gradient fills into native textures with document-space UV matrices.
- cc5958d: Import SVG linear and radial paint definitions, stop data and local gradient references.
- e354a1c: Honor inline SVG fill, stroke and display declarations during vector geometry import.
- 5e85706: Configure SVG physical output units and DPI for imported primitive coordinates, stroke lengths and gradients.
- bfff2ca: Preserve rounded SVG rectangle corners and physical units on shape attributes.
- 4842d2d: Read embedded SVG class and ID presentation rules, including stylesheets in definitions.
- 19d358a: Apply SVG skewX and skewY transforms to imported outlines and gradient coordinate systems.
- 36de2a3: Preserve imported SVG opacity channels and create solid fill and stroke materials.
- d3bae78: Preserve inherited SVG stroke presentation and transformed stroke widths when importing vector paths.
- edb2047: Expand local SVG use references to shapes, groups and symbols with instance transforms and paint inheritance.
- 4e3155b: Import and export glTF tangent morph targets and apply weighted tangent directions before skinning. Standard materials now render position, normal and tangent morphs consistently on WebGL and WebGPU.
- 2c0449a: Add angular sweeps for cones and cylinders and independent top and bottom cylinder radii. Partial caps use the same angular interval as the sides.
- 18b9109: Bake seeded mountain terrains with thermal erosion and clamped height and slope queries.
- fcf828f: Read Three.js BufferGeometry JSON as native geometry, including interleaved attributes, morphs and instance streams.
- 6e1e24d: Export editable native paths and shapes with explicit holes to Three.js Path and Shape JSON.
- 4046de1: Weld near-coincident corners of nonindexed meshes before splitting sharp edges. The weld tolerance defaults to 0.0001 and can be set to zero for exact matching.
- af378ce: Pack triangle ranges into spatial meshlets with independent culling bounds and source face mappings.
- 0f77992: Build colored, variable-width 3D brush strokes with rounded ends.
- 944e275: Pack and decode unit normals as unsigned Cartesian bytes or azimuth and Z words. Automatically select fixed-range or affine packing for UV coordinates.
- 06d339c: Preserve authored vertex tangent frames in native meshes, glTF import and export, geometry processing and both GPU backends.
- f5b0654: Add world-diameter wide-line meshes with round and butt caps, perspective attenuation and path-distance dashes.

### Patch Changes

- be1cb1a: Preserve blended morph normal directions when baking nonuniform scale or shear into geometry.
- 982aa48: Fill single-bridge hole contours and consistently detect square-hole bevel collapse at its exact size.
- 9ac6c96: Subdivide the cylindrical body of a capsule with heightSegments.
- 3ea1897: Distribute residual twist around closed extrusion paths and preserve closed Catmull–Rom frames in Three object imports.
- 40a655f: Remove duplicate closing shape vertices and merge adjacent overlapping extrusion samples in outlines and holes.
- 93fd453: Preserve boundary segments from triangles with three distinct collinear vertices when extracting wireframes and crease edges.
- 7d49a00: Keep convex hull boundaries closed and consistently wound for clouds with nearly coplanar faces by resolving uncertain orientation signs exactly.
- 15b0dd6: Match the default r187 axis gradients and grid palettes, including alternating polar ring colors.
- e9f73e8: Preserve authored tangent frames when combining meshes and rotate tangent directions through transported curve frames during mesh deformation.
- 31c8678: Build a beveled square when extrudeGeometry is called without arguments.
- 3312def: Create the default planar triangle when shapeGeometry is called without arguments.
- b2d0104: Preserve feature outlines on repeated and nonmanifold faces by pairing oppositely directed edges. Match near-coincident endpoints at four decimal places while emitting authored coordinates.
- a5eafed: Honor draw ranges and optional material groups in Draco mesh and point-cloud exports.
- 5ead50a: Accept explicitly closed outlines and holes in polygon triangulation and extrusion while preserving authored input indices.
- 51f6f95: Preserve named vertex attributes and shared per-instance inputs when merging geometry.
- 3404113: Preserve authored morph target names in glTF/GLB scene export, including imported names and independent label sets on shared geometry.
- 9dcddc3: Respect material groups when computing tangent frames and preserve existing tangents on unused vertices.
- 4bc5a0f: Preserve finite convex hull intersections for extreme coordinates and very small ray directions.
- 6279152: Honor indexed geometry groups and traversal order when extracting wireframe edges.
- 58f58a1: Support partial and reversed sweeps in circleSectorGeometry2D.
- 98a7e31: Reject unknown draw modes at the geometry boundary before serialization can silently change primitive topology.
- cf7bf79: Add fixed-resolution contour sampling and editable 2D Catmull–Rom spline construction. Correct nonzero fills for nested contours with the same winding and assign holes to the enclosing filled boundary.
- 343338d: Support independently subdivided plane axes in the native geometry factory.
- 67db33d: Support partial main-ring and tube cross-section sweeps in torusGeometry.
- f5821b3: Preserve distinct transformed vertex positions when exporting OBJ meshes far from the origin.
- f494ffb: Reconstruct Three.js BatchedMesh scene records with sparse handles, full-precision transforms, per-instance RGBA, visible draw ranges and per-camera frustum selection.
- 8f19a6f: Allow polar guides consisting only of radial spokes.
- 193a1dc: Preserve material groups and visible draw ranges when sampling CPU-deformed geometry. Changes to draw intervals take effect even when the palette and morph weights stay fixed.
- 0fe3bb8: Preserve material groups, visible element ranges and instance limits when welding vertices or splitting sharp edges.
- 422716e: Preserve secondary UVs during mesh concatenation and longest-edge subdivision.
- 8e66cef: Support negative and zero linear extrusion depths and zero axial bevel thickness. Keep normalized wall UVs finite when layers coincide.
- bbeaa87: Allow finite reversed, zero-length and multi-turn ring sweeps.
- 2a5278d: Keep consecutive SVG arcs joined during flattening and re-export, including after reflection, reversal or subdivision. Native path arcs retain intentional connecting segments.
- ac0478f: Match r187 cylinder side diagonals and omit collapsed cone apex triangles while preserving angular normals and UVs.
- db3de47: Update Rhino 3DM decoding to rhino3dm 8.35.0, mesh simplification to meshoptimizer 1.3.0, and OpenType outline parsing to opentype.js 2.0.0.
- e49b621: Package texture images in USDZ exports and bind material maps to USD Preview Surface inputs. Export both UV sets, per-map transforms, wrap modes, normal orientation, alpha cutoffs, and shared texture resources.
- Updated dependencies [d628bfb]
- Updated dependencies [f6f1f5e]
- Updated dependencies [599e76b]
- Updated dependencies [f65fdf3]
- Updated dependencies [6a08ac1]
- Updated dependencies [479d9d7]
- Updated dependencies [b3d89fb]
- Updated dependencies [de116a3]
- Updated dependencies [c5e1617]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [37d1f40]
- Updated dependencies [e74b6aa]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [6d30c13]
- Updated dependencies [6f0d953]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [0890d0d]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [2f7db75]
- Updated dependencies [eb72dc6]
- Updated dependencies [385daef]
- Updated dependencies [61c27a4]
- Updated dependencies [1e91092]
- Updated dependencies [7c990a9]
- Updated dependencies [e4ab01d]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [1809980]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [6e035e2]
- Updated dependencies [9283d64]
- Updated dependencies [92f5f68]
- Updated dependencies [009f724]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [397b378]
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.

### Patch Changes

- 5737b7e: Add bounded raw gzip asset loading through an injected streaming decoder. Isolate asynchronous texture residency by GPU allocation and preserve identity shaping for custom character atlases without glyph-ID maps.

  Skip winding tests for points outside ring bounds, preserving exact containment while reducing disjoint-path fill work.
