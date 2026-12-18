# Babylon.js geometry review

The scope is the 29 static methods declared by [MeshBuilder in @babylonjs/core 9.40.0](https://unpkg.com/@babylonjs/core@9.40.0/Meshes/meshBuilder.pure.d.ts).
The baseline is fourJS `373be66` plus the tiled ground change below.
Babylon builders create scene meshes. fourJS separates [geometry](../packages/geometry/src/index.ts) from render objects and materials.
The table identifies migration candidates from source inspection. Only the tiled ground vertex data has a Babylon differential check here.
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
| CreateRibbon                                                                         | `loftGeometry`                                                                                               | Check independent path and array closure, unequal path lengths, offset and distance UVs.                                  |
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
The builder does not register a scene object or implement Babylon's updatable mesh lifecycle.

## Verification

Run `cd packages/geometry && bun run test tests/tiled-ground.test.ts` after building workspace dependencies.
The [offline tests](../packages/geometry/tests/tiled-ground.test.ts) cover the default fixture, independent tile ranges, UV restarts, 32-bit index promotion and invalid inputs.

The differential run used 81 combinations with X bounds [−2, 6], Z bounds [1, 5] and tolerance 1e−6. All passed.

Run `node --test tools/babylon-native.test.mjs` after the workspace build. The [differential tests](../tools/babylon-native.test.mjs) use the pinned development dependency.
