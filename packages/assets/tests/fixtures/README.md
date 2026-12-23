# Bounded PNG codec fixture

`squoosh-png-3.1.1.wasm` is the unmodified
`codec/pkg/squoosh_png_bg.wasm` from the npm package `@jsquash/png@3.1.1`.
SHA-256: `263d6e658808a74b72a1a99c5cc1d619237e70c150db6e41d5d84d3d117ab9be`.

Source and ABI glue: [jSquash PNG](https://github.com/jamsinclair/jSquash/tree/main/packages/png).
Upstream describes this as the Squoosh PNG codec, implemented in Rust with the
`png` crate. License: Apache-2.0, reproduced in `squoosh-png-LICENSE`.

This test fixture is not included in the published assets package (`files: [dist]`).
Production callers pin and supply the same executable module through
`BoundedPngDecoderOptions.wasmBinary`. The adapter uses its own small ABI bridge,
so independent decoder instances never share jSquash's mutable singleton module.

The tests generate their tiny PNG images directly from known pixels, PNG chunks,
CRC32, and zlib, then decode through this real codec. The Wasm ceiling is imposed
before instantiation; an allocator exhaustion test exercises the guest decoder.

`red.png` is an original, generated 1×1 RGBA8 opaque red PNG for the browser
regression. Its scanline bytes are `[0, 255, 0, 0, 255]` (filter 0 + RGBA).

## Radiance RGBE panorama

`venice-sunset-rows.hdr` contains the original compressed scanlines 230 and 231 (zero-based, top first) of Poly Haven’s CC0 _Venice Sunset_ panorama. Its resolution header was adjusted to 1024 × 2. The original Three.js r187 image has SHA-256 `0e72ed46b5316cb5fb67fc81ff85b024a09146fd89ef3811a8d2299647ada118`. [Poly Haven asset](https://polyhaven.com/a/venice_sunset) · [License](https://polyhaven.com/license) · [r187 source image](https://github.com/mrdoob/three.js/blob/r187/examples/textures/equirectangular/venice_sunset_1k.hdr)

The reference digest in the test comes from Three.js r187 `HDRLoader.setDataType(FloatType).parse()`, with the two output rows reversed into native UV order and each component serialized as a little-endian float32.

## VTK PolyData cube

`vtk/cube_binary.vtp` is the unmodified binary-compressed example from Three.js r180. The VTKLoader examples were removed before r187. The reference digest in the test uses the r187 VTKLoader to read the file and covers all positions, triangulated indices and normals, serialized in little-endian order. [Source fixture](https://github.com/mrdoob/three.js/blob/r180/examples/models/vtk/cube_binary.vtp) · [Three.js license](https://github.com/mrdoob/three.js/blob/r180/LICENSE)

`rhino/cached.3dm` is an original 3DM archive authored with OpenNURBS through rhino3dm 8.32.1. It contains a colored UV quad, a colored point cloud, a box Brep with one cached face, an extrusion with a cached render mesh, one point and one line.

`rhino/subd_creases.3dm` is the unmodified creased cube from Robert McNeel & Associates' rhino3dm test suite. Its six quad faces use crease-dependent vertex normals. [Source fixture](https://github.com/mcneel/rhino3dm/blob/ae6555d7b11389b453c31d5087ee5f8519eae808/tests/models/subd_creases.3dm) · [MIT license](rhino/LICENSE-rhino3dm.txt)

The remaining `rhino/*.3dm` files are original archives, written with rhino3dm 9.2.0 for these tests:

- `scene.3dm`, `scene_lights.3dm` and `scene_text.3dm` contain layers with curves, block placements, world lights and text dots.
- `uncached.3dm` contains a point cloud without colors and an extrusion without display meshes, and `point_light.3dm` a single light.
- `variants_v2.3dm`, `variants_v4.3dm`, `variants_v5.3dm` and `variants_v8.3dm` contain the same objects, attributes, layers and materials in the archive layouts of Rhino 2, 4, 5 and 8.
- `subd_v5.3dm` contains a creased SubD cylinder in the layout of Rhino 5, which stores a mesh with the SubD as its user data.
- `subd_cases.3dm`, `subd_mixed.3dm`, `subd_v6.3dm`, `subd_mixed_v6.3dm` and `subd_v7.3dm` contain generated SubD cages with creases, corners, darts, sharpness and boundaries.

`tests/recorded/rhino-*.json` holds the results of rhino3dm 9.2.0 for these files.

## Google Draco decoder

`draco/draco_wasm_wrapper.js.txt` and `draco/draco_decoder.wasm` are unmodified copies of the default Google Draco decoder build shipped with Three.js r187 in `examples/jsm/libs/draco`. The wrapper has a `.txt` suffix so formatters and linters leave it alone. SHA-256: `e8049906ef3f8f75d3456c22a3f31bfdfe5b5b5bd09ccdec613b9e9a49d554d8` and `c55a594e8ffd18426d36b27fea9618af3df5e173640a3e56d46f09d76f0574f2`. [Source files](https://github.com/mrdoob/three.js/tree/r187/examples/jsm/libs/draco) · [Draco](https://github.com/google/draco) · [Apache-2.0 license](draco/LICENSE)
