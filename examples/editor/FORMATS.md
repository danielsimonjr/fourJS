# Files in the fourJS editor

Use **File → Save project** to keep an editable copy before exchanging a model. The editor writes version 2 of its `fourJS.scene-editor` JSON format. **Open project** accepts versions 1 and 2 and replaces the scene. Dropping a single fourJS project JSON does the same. Project files retain the object tree, editable shape parameters, local images, project settings, keyframes and [script source](SCRIPTING.md). Browser preferences and undo history stay on the device.

## Import models and local resources

Choose **File → Import model** or drop the files together onto the editor. The editor adds the imported objects in one undoable edit after validating the batch.

- For a separate-buffer glTF, select the `.gltf`, the referenced `.bin` files and every texture at once. A self-contained GLB usually needs only the `.glb` file.
- For Wavefront, select `.obj`, `.mtl` and the images named by the material library. Missing material libraries can leave a model with default materials. Include any LDraw `.dat` parts alongside the model.
- Relative resource paths resolve by file name, ignoring case. For example, `textures/paint.png` matches a selected `paint.png`. Two files with the same name in different folders are ambiguous. Give them unique names and update their references. Remote model resources are disabled.
- A single ZIP can contain the models and companions. Use stored or deflated entries, avoid nested ZIPs and keep only the intended model files in the archive. The importer treats each supported model extension as an input. A published website ZIP has a different purpose.

| Model input                                    | What the editor reads                                                                                                                                                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.glb`, `.gltf`                                | The default glTF scene or the first scene if no default is specified. Supported meshes, transforms, cameras, lights, materials, bones and transform keyframes become editable items.                                                          |
| `.drc`                                         | Standalone Draco triangle meshes or point clouds with supported vertex attributes.                                                                                                                                                            |
| `.obj`, `.ply`, `.stl`                         | Geometry, with supported material or vertex data when present. PLY and STL can be text or binary.                                                                                                                                             |
| `.json`, `.js`                                 | Three Object, BufferGeometry or editor app JSON. App import reads the scene and supported editor camera. The importer accepts plain JSON in either extension. It discards app scripts and never evaluates JavaScript wrappers or worker code. |
| `.dae`, `.kmz`, `.fbx`, `.3ds`, `.3dm`, `.wrl` | Supported COLLADA, packaged COLLADA, FBX, 3D Studio, Rhino and VRML geometry and scene nodes. Native authoring operations are flattened to meshes.                                                                                            |
| `.usd`, `.usda`, `.usdc`, `.usdz`              | Supported USD scenes and local layers or packaged assets.                                                                                                                                                                                     |
| `.3mf`, `.amf`, `.ldr`, `.mpd`, `.vox`, `.md2` | Supported printing, LDraw, voxel and MD2 model geometry. MD2 imports a static mesh.                                                                                                                                                           |
| `.pcd`, `.xyz`                                 | Point clouds.                                                                                                                                                                                                                                 |
| `.svg`                                         | Tessellated fills and strokes. Paint server references use a solid fallback.                                                                                                                                                                  |
| `.zip`                                         | A local bundle of the above models and companion files.                                                                                                                                                                                       |

Readers support subsets of these formats. Multiple material draws may become separate children. A file can require features outside the editor's data model, such as authored shader graphs, morph animation, negative scale or external services. Keep the source file to preserve those features.

### Lines

Use **Advanced material** on a line object to switch between basic and dashed lines. Edit the dash length, gap and scale. Project JSON and supported Three object JSON keep the editable pattern. Dash distances are recomputed from consecutive segment pairs, so custom distance attributes can change on import. Skinned lines and patterns above the preview limit keep their original solid geometry. GLB and glTF exports preserve the underlying line geometry.

### Compression and textures

The editor loads codecs from its own build on demand. The exact versions are development dependencies of this repository and their browser assets ship with the editor.

- Google `draco3d` 1.5.9 decodes standalone DRC and `KHR_draco_mesh_compression` glTF primitives. It also encodes selected triangle meshes. The editor caps each Draco WebAssembly heap at 128 MiB. See the [local Draco license](public/draco-LICENSE.txt).
- `meshoptimizer` 1.3.0 decodes `EXT_meshopt_compression` and `KHR_meshopt_compression` buffer views. The reader caps decoded views at 64 MiB per document.
- `@h00w/basis-universal-transcoder` 2.1.0 decodes `KHR_texture_basisu` images. Supply external `.ktx2` files alongside the model. The adapter converts the first mip of a single 2D ETC1S or UASTC image to RGBA8. It accepts top-down and bottom-up rows with rightward pixels. The WebAssembly heap limit is 128 MiB.

PNG, JPEG and WebP material images can be embedded or supplied as companions. BMP, GIF and TGA companions are converted to PNG. A GIF supplies its first frame. The material picker also accepts these formats and scales images to at most 1,536 pixels on the longest edge. For the model importer, each image may be up to 4,096 pixels per edge and the batch can decode up to 16,777,216 pixels. Material data URLs are limited to 4 MiB each and 24 MiB in aggregate. Each material can use up to eight maps. Texture preview and re-export use a maximum edge of 2,048 pixels.

### Animation and skinning

The editor samples supported glTF and Three JSON transform tracks at their authored key times, combining position, rotation and scale into one timeline per object. Clips follow one another in file order with a millisecond between them. The project timeline expands to fit. Playback interpolates XYZ angles and vectors linearly. Curve tangents, quaternion interpolation, clip names, blending and independent playback controls do not round-trip.

Skins retain ordered bone references, inverse bind matrices and four joint indices and weights per vertex. Keep the referenced joints in the scene. Bound geometry cannot use mesh modifiers. The project allows 2,000 keys per object, 20,000 total and one hour of animation.

GLB and glTF can preserve up to four named morph targets per mesh and their current weights. The editor stores the target positions separately from the base geometry. Each target counts against the vertex budget. The timeline imports transform channels only. A morph-weight animation needs separate authoring after exchange.

## Export choices

| Output          | Scope and trade-offs                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GLB or glTF     | Visible scene hierarchy with supported standard materials, cameras, lights, skinning and one transform clip. Orthographic cameras need centered bounds for glTF export. The editor writes ordinary geometry and image data. Original Draco, Meshopt and Basis compression settings, mip chains, custom shaders and extension metadata may be lost. Preview lights, viewport helpers and the editor grid are excluded. |
| DRC             | Selected triangle mesh or convertible primitive in local coordinates. The encoder quantizes positions to 16 bits and can write normals, UVs and colors. Vertex order can change. Materials, object transforms, rigs and keyframes stay in the project.                                                                                                                                                                |
| OBJ             | Selected subtree in world coordinates, including supported triangles, lines and points. Uses bind geometry. No companion MTL is produced.                                                                                                                                                                                                                                                                             |
| PLY             | ASCII or little-endian binary world-space mesh data. Lines are excluded. Point draws switch output to a point cloud.                                                                                                                                                                                                                                                                                                  |
| STL             | ASCII or binary world-space triangles in the current pose. No color or texture data.                                                                                                                                                                                                                                                                                                                                  |
| USDZ            | Visible scene packaged with supported materials and animation. USD import does not restore the editor timeline.                                                                                                                                                                                                                                                                                                       |
| Object JSON     | A Three object hierarchy with supported geometry, materials, texture data, skeletons and transform animation. Use project JSON for full editor state.                                                                                                                                                                                                                                                                 |
| PNG, JPEG, WebM | Export the viewport as PNG, or choose **Render** for a still or VP8 WebM with custom settings. Video requires an available browser encoder.                                                                                                                                                                                                                                                                           |
| Website ZIP     | A player with scene data and local assets. **Include editor** adds the editing page. Extract the ZIP and serve the directory over HTTP.                                                                                                                                                                                                                                                                               |

OBJ, PLY and STL can include hidden geometry. Inspect exported files before sharing them. Save the original project separately when exchanging assets with other tools.

## Size limits

A batch may contain up to 256 files and 64 MiB of source data. ZIP entries share a 64 MiB uncompressed limit. A saved project can occupy up to 64 MiB. A scene allows 256 object units, counting each rover assembly and text object as 16 units. Imported geometry may contain up to one million vertices and three million indices across the project. Material images, geometry and keyframes all contribute to the serialized project size.
