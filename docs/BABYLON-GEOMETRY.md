# Babylon.js geometry review

The scope is the 29 static methods declared by [MeshBuilder in @babylonjs/core 9.40.0](https://unpkg.com/@babylonjs/core@9.40.0/Meshes/meshBuilder.pure.d.ts).
The baseline is fourJS `373be66` plus the tiled ground change below.
Babylon builders create scene meshes. fourJS separates [geometry](../packages/geometry/src/index.ts) from render objects and materials.
The table identifies migration candidates from source inspection. The differential tests below cover tiled ground vertex data, ribbon closure and straight extrusion boundaries.
Standalone builders outside this object, CSG, mesh simplification, picking, material behavior and scene lifecycle need separate review.

## Builder inventory

| Babylon methods                                                                      | Native starting point                                                                                        | Behavior still to check or implement                                                                                      |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| CreateBox, CreateCylinder, CreateSphere, CreateCapsule, CreateTorus, CreateTorusKnot | `boxGeometry`, `cylinderGeometry`, `sphereGeometry`, `capsuleGeometry`, `torusGeometry`, `torusKnotGeometry` | Translate diameter, radius, cap and arc conventions per builder. Compare seams, cap UVs and face orientation.             |
| CreateDisc, CreatePlane                                                              | `circleSectorGeometry2D`, `planeGeometry`                                                                    | Compare partial arcs, front faces, plane orientation and back-side UVs.                                                   |
| CreateTiledBox, CreateTiledPlane                                                     | `segmentedBoxGeometry`, `planeGeometry`                                                                      | Subdivisions alone do not generate independent clipped tile UVs. Add alignment, alternating patterns and partial tiles.   |
| CreateGround                                                                         | `heightFieldGeometry` with zero samples                                                                      | Compare Z row order, UV origin and cell diagonals.                                                                        |
| CreateGroundFromHeightMap                                                            | `heightFieldGeometry` after decoding samples                                                                 | Test image sampling, color filters, height scaling, alpha holes and completion callbacks.                                 |
| CreateTiledGround                                                                    | [`tiledGroundGeometry`](../packages/geometry/src/tiled-ground.ts)                                            | CPU streams checked below. Exercise material assignment and drawing separately.                                           |
| CreateRibbon                                                                         | `loftGeometry`                                                                                               | Check unequal path lengths, offset, normals across array seams and distance UVs.                                          |
| CreateLines, CreateLineSystem, CreateDashedLines                                     | `BufferGeometry` in lines mode, `dashedLineGeometry`                                                         | Expand polylines to independent segments. Compare dash counts, per-point colors and in-place updates.                     |
| ExtrudeShape, ExtrudeShapeCustom, ExtrudePolygon, CreatePolygon                      | `extrudeGeometry`, `shapeGeometry`, `projectedExtrusionGeometry`                                             | Map XY profiles and Z extrusion to the requested frame. Verify holes, caps, per-step rotation and scale callbacks.        |
| CreateLathe, CreateTube                                                              | `latheGeometry`, `tubeGeometry`                                                                              | Check partial sweeps and caps. The current tube accepts a constant radius. Test distance-dependent radii and sharp turns. |
| CreatePolyhedron, CreateIcoSphere                                                    | `polyhedronGeometry`, `icosahedronGeometry`                                                                  | Compare predefined solids, subdivisions, flat normals and face UVs.                                                       |
| CreateGeodesic, CreateGoldberg                                                       | No dedicated builder found                                                                                   | Verify frequency pairs, dual topology, face neighbors and face attributes.                                                |
| CreateDecal                                                                          | `decalGeometry`                                                                                              | Check clipping in projector space and deformation after skinning.                                                         |
| CreateText                                                                           | [`textGeometry`](../packages/text/src/typeface.ts)                                                           | Check glyph metrics, holes and extrusion depth with the same typeface.                                                    |

## Tiled ground contract

Use `tiledGroundGeometry` from `@danielsimonjr/fourjs/geometry`. The [reference vertex builder](https://unpkg.com/@babylonjs/core@9.40.0/Meshes/Builders/groundBuilder.pure.js)
defaults to a single quad spanning −1 to +1 along X and Z. Both builders place the ground at Y = 0 and restart UVs at each tile.
For `subdivisions = {w: S, h: T}` and `precision = {w: P, h: Q}` there are
`S × T × (P + 1) × (Q + 1)` vertices and `6 × S × T × P × Q` indices.
Tile `(column, row)` begins at index offset `(row × S + column) × 6 × P × Q`.
Use `geometry.addGroup(offset, 6 * P * Q, materialIndex)` for a separate material range.

fourJS uses right-handed counterclockwise winding. Each reference cell
`[b,c,d, a,b,d]` maps to `[a,d,b, b,d,c]` to preserve the diagonal and point both geometric normals up.
Shared lattice samples keep adjacent positions identical, even though seam vertices have distinct UVs.
fourJS rejects invalid counts instead of mutating caller options to clamp them.
Bounds must increase and all steps must survive Float32 rounding.
Before allocating any typed arrays, the builder checks both axes and enforces a fourJS limit of 64 MiB per ground for combined output streams (32 bytes per vertex and two or four bytes per index). Split larger grounds along tile boundaries.
The builder does not register a scene object or implement Babylon's updatable mesh lifecycle.

## Verification

Run `cd packages/geometry && bun run test tests/tiled-ground.test.ts` after building workspace dependencies.
The [offline tests](../packages/geometry/tests/tiled-ground.test.ts) cover the default fixture, independent tile ranges, UV restarts, 32-bit index promotion and invalid inputs.

The differential test uses 81 combinations with X bounds [−2, 6], Z bounds [1, 5] and tolerance 1e−6.

Run `node --test tools/reference/babylon/native.test.mjs` after the workspace build. The [differential tests](../tools/reference/babylon/native.test.mjs) check fourJS against vertex data recorded from 9.40.0. No Babylon package is installed.

## Ribbon and extrusion closure

Run `node --test tools/reference/babylon/topology.test.mjs` after building. The [topology fixtures](../tools/reference/babylon/topology.test.mjs) compare the following cases against recorded Babylon 9.40.0 output.

- **Ribbon.** For equal-length paths, pass `closed: closePath` to [loftGeometry](../packages/geometry/src/loft.ts). Babylon defaults to an open path while fourJS defaults to a closed section. To reproduce `closeArray`, append the first section once. All four combinations match vertex positions and triangle connectivity after reversing Babylon winding. The fixture uses three sections of four points. Appending a section duplicates the ring without smoothing its normals across that seam. Single-path offsets, unequal lengths and identical UV streams are outside this mapping.
- **Extrusion.** Sweep a 3 × 2 rectangular profile four units along +Z with +X as the initial normal. Babylon uses `closeShape: true` and either `NO_CAP` or `CAP_ALL`. Pass `depthOrigin: "start"` and the corresponding `capped` flag to [extrudeGeometry](../packages/geometry/src/primitives-3d.ts). Both uncapped surfaces have area 40 and the same eight exposed edges. Both capped surfaces have area 52 and no exposed edges. The test welds coincident positions and ignores collapsed fan triangles because Babylon adds cap centers and fourJS triangulates the polygon. Raw indices differ. An uncapped fourJS extrusion still closes the profile. Use an open loft for open sections. The straight builder has no separate start and end cap flags. This check does not cover closing the sweep path, curved frames, holes or custom scale and rotation.
