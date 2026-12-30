# Files in the fourJS editor

Use **File → Save project** to keep an editable copy before exchanging a model. The editor writes version 2 of its `fourJS.scene-editor` JSON format. **Open project** accepts versions 1 and 2 and replaces the scene. Dropping a single fourJS project JSON does the same. Project files retain the object tree, editable shape parameters, local images, project settings, keyframes and [script source](SCRIPTING.md). Browser preferences and undo history stay on the device.

## Open or merge Object JSON

Choose **File → Open project** to replace the current project with a complete Three Object JSON document whose root is a Scene, or with a Three editor app JSON that contains one. Select the JSON and its local image files together. The editor validates all selected files before replacing the document. It reads supported objects, animations and the app camera, and ignores app scripts.

Choose **File → Import model** or drop Object JSON to add objects without changing the current background, environment or fog. Use this path for a group, a mesh or a batch of models. Dropping a fourJS project still opens the saved project.

**Export → Object (.json)** writes a Scene with a solid color, screen image or equirectangular background, separate or linked equirectangular lighting, and linear or exponential squared fog. Shared panoramas use one image. Three stores absolute rotations in radians. The editor shows degrees and treats a linked light rotation as an offset from the background.

- Supply a flat image or an equirectangular panorama. Convert six-face cubes, X or Z rotations and screen UV transforms before opening. The editor supports Y rotation, intensities up to 10 and background blur from 0 to 1.
- Local images use the model texture limits. HDR export embeds linear half-float pixels, up to 2,097,152 pixels in total. The editor converts imported half-float panoramas to Radiance HDR for project storage, so some precision is lost.
- Studio, room, outdoor and solid-color light presets have no direct Object JSON equivalent. Keep a fourJS project to preserve these lighting choices and the complete editor settings.

## Import models and local resources

Choose **File → Import model** or drop the files together onto the editor. The editor adds the imported objects in one undoable edit after validating the batch.

- For a separate-buffer glTF, select the `.gltf`, the referenced `.bin` files and every texture at once. A self-contained GLB usually needs only the `.glb` file.
- For Wavefront, select `.obj`, `.mtl` and the images named by the material library. Missing material libraries can leave a model with default materials. Include any LDraw `.dat` parts alongside the model.
- In browsers that support folder access, use **File → Import model folder** or drop a folder onto the editor. You can also select a single ZIP with stored or deflated entries. Keep only the intended models and companions in the folder or ZIP. The editor treats every supported model extension as an input and skips dotfiles, hidden directories with names starting in a dot and `__MACOSX`. Nested ZIPs are unsupported.
- Folders and ZIPs preserve relative paths. For example, `chairs/seat.obj` can name `materials/seat.mtl`, which can refer to `../images/fabric.png` in `chairs/images`. A second set under `sofas/` can use the same names. No other directory is searched for a missing image. Imported objects keep their display names without folder prefixes.
- When you select loose files, the browser supplies only file names, so `textures/paint.png` matches a selected `paint.png`. Matching ignores case and normalizes Unicode to NFC. Duplicate paths after normalization are rejected. Each path may occupy up to 4,096 UTF-8 bytes. Resources come only from the selection. Remote access is disabled.

| Model input                                    | What the editor reads                                                                                                                                                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.glb`, `.gltf`                                | The default glTF scene or the first scene if no default is specified. Supported meshes, transforms, cameras, lights, materials, bones, transform keyframes and morph weights become editable items.                                           |
| `.drc`                                         | Standalone Draco triangle meshes or point clouds with supported vertex attributes.                                                                                                                                                            |
| `.obj`, `.ply`, `.stl`                         | Geometry, with supported material or vertex data when present. PLY and STL can be text or binary.                                                                                                                                             |
| `.json`, `.js`                                 | Three Object, BufferGeometry or editor app JSON. App import reads the scene and supported editor camera. The importer accepts plain JSON in either extension. It discards app scripts and never evaluates JavaScript wrappers or worker code. |
| `.dae`, `.kmz`, `.fbx`, `.3ds`, `.3dm`, `.wrl` | Supported COLLADA, packaged COLLADA, FBX, 3D Studio, Rhino and VRML geometry and scene nodes. Native authoring operations are flattened to meshes.                                                                                            |
| `.usd`, `.usda`, `.usdc`, `.usdz`              | Supported USD scenes and local layers or packaged assets.                                                                                                                                                                                     |
| `.3mf`, `.amf`, `.ldr`, `.mpd`, `.vox`, `.md2` | Supported printing, LDraw, voxel and MD2 model geometry. MD2 imports a static mesh.                                                                                                                                                           |
| `.pcd`, `.xyz`                                 | Point clouds.                                                                                                                                                                                                                                 |
| `.svg`                                         | Tessellated fills and strokes. Paint server references use a solid fallback.                                                                                                                                                                  |
| `.zip`                                         | A local bundle of the above models and companion files.                                                                                                                                                                                       |

Readers support subsets of these formats. Multiple material draws may become separate children. A file can require features outside the editor's data model, such as authored shader graphs, more than four morph targets, negative scale or external services. Keep the source file to preserve those features.

### Lines

Use **Advanced material** on a line object to switch between basic and dashed lines. Edit the dash length, gap and scale. Project JSON and supported Three object JSON keep the editable pattern. Dash distances are recomputed from consecutive segment pairs, so custom distance attributes can change on import. Skinned lines and patterns above the preview limit keep their original solid geometry. GLB and glTF exports preserve the underlying line geometry.

### Compression and textures

The editor loads codecs from its own build on demand. Draco and Basis are pinned development dependencies. Their browser assets ship with the editor.

- Google `draco3d` 1.5.9 decodes standalone DRC and `KHR_draco_mesh_compression` glTF primitives. It also encodes selected triangle meshes. The editor caps each Draco WebAssembly heap at 128 MiB. See the [local Draco license](public/draco-LICENSE.txt).
- The native TypeScript decoder reads `EXT_meshopt_compression` and `KHR_meshopt_compression` buffer views, including vertex and index data and the exponential, octahedral, quaternion and color filters. The reader caps decoded views at 64 MiB per document.
- `@h00w/basis-universal-transcoder` 2.1.0 decodes `KHR_texture_basisu` images. Supply external `.ktx2` files alongside the model. The adapter converts the first mip of a single 2D ETC1S or UASTC image to RGBA8. It accepts top-down and bottom-up rows with rightward pixels. The WebAssembly heap limit is 128 MiB.

PNG, JPEG and WebP material images can be embedded or supplied as companions. BMP, GIF and TGA companions are converted to PNG. A GIF supplies its first frame. The material picker also accepts these formats and scales images to at most 1,536 pixels on the longest edge. For the model importer, each image may be up to 4,096 pixels per edge and the batch can decode up to 16,777,216 pixels. Material data URLs are limited to 4 MiB each and 24 MiB in aggregate. Each material can use up to eight maps. Texture preview and re-export use a maximum edge of 2,048 pixels.

A packed glTF metallic-roughness texture supplies **Roughness** from the green channel and **Metalness** from the blue channel. A shared Object JSON image works the same way. Both map slots are editable and each counts toward the eight-slot limit. Assigning an image to only one factor leaves the other factor at its scalar value. The editor copies the shared decoded pixels only once per CPU still.

Under **Advanced material → Texture maps**, **Normal scale** sets X and also Y until you set **Normal scale Y**. A negative Y carries the glTF normal direction into the editor’s bottom-up texture coordinates. Object JSON supports independent X and Y scales. GLB and glTF require equal magnitudes. Use the same or opposite signs to match the image.

### UV sets and sampling

For a triangle mesh, open **Advanced material → Texture maps → Texture coordinates**. Choose **Mapped texture**, then set its UV stream, offset, repeat and rotation. Coordinates start at the lower left. A negative repeat mirrors an axis. Wrap each axis independently. Magnification and minification control the raster sampler. The CPU still renderer uses the magnification filter at the base image level. **Reset mapping** returns the selected map to UV0, identity, clamp-to-edge and linear filtering. Each edit supports Undo.

To add a second set, use **Geometry → Modifier → Unwrap UV1** on an editable mesh with up to 8,192 triangles. **Unwrap UVs** replaces the first set. A material using UV1 needs a mesh with that stream before assignment. Old projects use UV0 by default. The light map supports UV set and sampler changes only. Environment, matcap and gradient use generated coordinates.

GLB, glTF and Object JSON preserve two authored UV sets for triangle meshes. For glTF, provide consecutive `TEXCOORD_0` and `TEXCOORD_1` attributes even when a material uses only UV1. The editor converts glTF’s top-left coordinates and `KHR_texture_transform` into the editor orientation. An imported Object JSON rotation pivot is folded into its offset.

- glTF scales, rotates and translates. Object JSON rotates before scaling. Use **Rotate before scaling** to select this order. A rotated nonuniform scale may fit only one format. In that case, export to that format or keep the project.
- glTF packs roughness and metalness into one image. Use matching dimensions, UVs, wrapping and filters for these maps. Object JSON and project files support independent bindings.
- Model exchange can lose separate alpha, bump and displacement maps. Keep the project file to preserve all editing controls.

Object JSON keeps a camera-facing Sprite and its SpriteMaterial with center, tint, local color map, screen rotation, size attenuation, opacity, alpha test, alpha hash, blending and depth controls. Use an untransformed color map. Sprites resized with **Width** or **Height** export under an extra transform so their children and animated scale stay unchanged. Prefer **Scale** when you want a single node.

Mesh formats cannot preserve a camera-facing sprite. Hide sprites to export the other objects or choose **Object (.json)** to keep them. OBJ checks only the selected subtree. Use raster rendering for stills and video that include sprites.

Object JSON stores point clouds as editable points with their vertex colors, indices, point size and size attenuation. Orthographic cameras use pixel sizes. With a perspective camera, enable **Size attenuation** for points that shrink with distance.

Object JSON keeps the four edges and zoom of an orthographic camera. Imported orthographic cameras use **Custom frustum** so a change of viewport shape preserves their framing. glTF stores the projected half-width and half-height, including zoom. It requires a centered lens. For an off-center lens, export Object JSON or save the project.

Object JSON and glTF distinguish a cutout from a blended material. An alpha cutoff can hide pixels on an opaque surface even when opacity is less than one. Object JSON also retains depth testing and writing. The project file preserves the editor's additional material controls.

## Animation and skinning

### Visibility, color and opacity

Select an object and open **Keyed appearance** in its inspector. Enable **Animate visibility** to show or hide the object and its children. For a primitive or imported mesh with a single paint material, enable **Animate color** or **Animate opacity**. Sprites and the rover's multi-material assemblies support visibility only.

1. Enabling a channel copies the static value to all existing keys. With an empty timeline it creates one key at the playhead.
2. Move the playhead and edit **Visible**, **Color** or **Opacity**. The editor records a key at that time, sampling the other enabled channels and transforms. Each item shares one set of key times.
3. Visibility changes at the next key. Color and opacity fade linearly by default. **Hold color** and **Hold opacity** keep the current value until the next key. Open **Animation tracks** to scrub each plot or use its arrow keys to jump between keys.
4. **Stop** returns to the static appearance. Turning off a channel removes its values from every key and restores the static value. **Undo** restores the channel. **Remove keyframe** deletes the entire pose at the playhead.

The inspector uses sRGB swatches. Keys store linear RGB and opacity in the range 0 to 1. Animated opacity enables transparency by default. Check **Transparent** if a material explicitly disables blending. Custom shader graphs can ignore the material tint. During scripted playback, changes from the saved visibility, RGB color or opacity override the corresponding keyed values. [Script paint changes](SCRIPTING.md#changing-a-material) are temporary.

Project saves, the website player and rendered frames use these channels. Object JSON stores boolean `visible` tracks on the object and `material.color` and `material.opacity` tracks on its drawable mesh. Reimport can put these on separate parent and child objects. The editor accepts these three typed paths, without evaluating arbitrary property access. Materials in arrays and individual RGB component tracks are unsupported. Missing channels in other clips use the original scene values. Values outside the supported range stop the import. GLB, glTF and USDZ export static appearance with their supported transform and morph animations. Save the project for editable appearance keys.

### Timing, clips and interpolation

The editor keeps authored key times on supported glTF and Three JSON tracks. Clips in a model follow one another in file order with a millisecond between them. The project timeline expands to fit. Models imported together can have overlapping ranges. Duplicate clip names receive distinct labels. **Project → Animation** selects one of up to 64 named ranges. The editor holds each stepped channel until its next key. In Object JSON, separate transform axes and morph weights can have different timing. For example, X can jump at the next key while Y moves continuously. A component track takes precedence over the corresponding part of a vector track. Project files preserve these independent holds, including after a key is inserted. Older whole-channel step and spherical modes still load. Linear quaternion tracks follow the shortest arc between orientations. New rotations authored in the editor still interpolate XYZ angles so a full turn plays through. The graph shows jumps as vertical steps. A position track with a jump has no continuous motion path.

Whole-vector position and scale tracks retain their cubic shape and editable slopes. This covers glTF `CUBICSPLINE`, Object JSON smooth vectors and Bézier vectors with time handles at one third and two thirds of each interval. **Transform curves** edits independent incoming and outgoing XYZ slopes in local units per second. Positions must stay between −10,000 and 10,000, and scale components between 0.001 and 1,000, including at interior extrema. Inserting a key on the preview or cutting a clip splits the curve at the sampled pose and derivative. Removing a key between two cubics reconnects the remaining slopes. Removing a key between a cubic and a linear or held span discards the unmatched slope.

GLB and glTF write those curves as `CUBICSPLINE`. Object JSON writes Bézier handles at equal time thirds. On a curved track, adjacent linear intervals use the same slope at both ends. File formats can round times, values and handles to float32. Use **Save project** to retain the original per-interval choices and precision.

For rotation, morph weights, material channels, component overrides and Bézier time handles outside the supported thirds, the editor approximates nonlinear tracks with additional editable keys. It checks each interval at one quarter, one half and three quarters. The editor compares the native curve with linear interpolation for numeric values and vectors, or shortest-arc interpolation for quaternions. A difference above 0.001 source units or 0.001 radians for rotations triggers another split and another round of checks. This sampling can miss narrow variations between probes. Export keeps the sampled motion and discards the original curve handles and tangents.

Added keys count toward the limits of 2,000 per object and 20,000 per project, including all selected files. Import also stops when a segment needs more than 16 levels of subdivision or new times would coincide at float32 precision. Simplify sharp curves or trim the source clips before retrying.

Changing parents can convert local cubic slopes into sampled keys and can add keys to preserve an inherited path. The editor checks the rebased transform at quarter, half and three-quarter times against the same 0.001 position, scale and rotation tolerances. Larger turns may require extra samples even when those probes agree. A move to another animated parent also accounts for its keys within the inherited time range. A limit or unsupported transform cancels the whole edit, including moves of sibling objects.

GLB, glTF and Object JSON preserve a channel's step mode when it applies throughout the exported range. Object JSON can write mixed axes and morph slots as separate number tracks when there is no cubic interval on that channel. Euler components use radians in Object JSON. If the same range also uses spherical motion, rotation stays on a single quaternion track.

A single file track has one interpolation mode. glTF packs all axes of a transform or all weights of a mesh together. When a track combines steps with continuous motion, the writer inserts a sample at the preceding float32 time if one fits. Moving components continue to that time, while held components keep their old values. The jump then takes one float32 interval. Object JSON uses the same short transition for a hold on a cubic track. Reimporting a baked jump gives continuous keys. Use **Save project** to keep the exact step instructions.

To represent a held Euler angle alongside moving angles on a quaternion track, the writer subdivides until each angle changes by at most 90° and the midpoint orientation differs by at most 0.001 radians. Values between samples can differ. The same precision and key limits apply to these extra samples. Widely spaced ordinary Euler keys can still lose full turns on quaternion export. Add intermediate poses for spins.

### Clip layers

Each base clip can blend up to three other named ranges, each used once. A clip cannot reference itself. Every layer reads its source keys directly, so even cycles such as A referencing B and B referencing A take a single pass. Playing A samples B's raw range and ignores B's own layers. **Full timeline** plays the original tracks.

- The base clip controls duration, playback direction, speed and looping. **Source start** and **Source end** map the beginning and end of the base clip to fractions of the source range. Use 0 to 1 for the full source, 1 to 0 to reverse it, or equal values to hold a pose. Trimming the base or source rescales this mapping. Splitting a base divides its mappings and fades at the cut. References to a split source follow the half with its original name. Renames update references, and deletion removes associated layers.
- **Layer target** applies a layer to every animated object or a single object. The project keeps the object's ID across renames. A missing target silences the layer until you restore the object or select another one. Selecting a group changes its local motion. Child objects keep their own animation and inherit the group's transform.
- **Layer mode → Add motion** adds the change since the first frame of the named source range. The reference stays fixed when you reverse the layer, adjust its source fractions or split the base. Position, scale and morph weights use weighted differences within the editor's limits. A range that starts with spherical interpolation uses the shortest local quaternion delta. Other ranges weight authored Euler turns before composing them in local space. Color, opacity and visibility come from the preceding layers. For example, a source moving from 2 to 6 adds 2 units at half weight.
- In **Blend** mode layers blend from top to bottom. Each weight changes linearly from **Start weight** to **End weight**. A weight of 0 keeps the result so far. A weight of 1 replaces it with the layer. For example, two layers at 0.5 leave 25% of the original position, 25% of the first layer and 50% of the last. Reorder layers with the arrows. The controls use the same 0 to 1 range for source fractions and weights.
- The default blend interpolates local positions, scales, morph weights, opacity and linear RGB. Rotations take the shortest arc and visibility switches to the incoming value at a weight of 0.5. All layers share one clock.
- During preview, the inspector displays the blended pose read-only. The graph and timeline markers show the base keys. Choose **Edit base clip** to mute layers and edit those keys, then **Preview layers** to restore the mix. Select the source clip or **Full timeline** to edit the other keys. Changes to layer settings, including muting, are undoable. Approved scripts start with the authored objects. The player applies their changes on top of the sampled motion each frame.
- **Save project** and **Publish website** keep the layers and the enabled state. **Render → Video** uses the active mix. **Render → Image** uses the previewed pose or the static scene after **Stop**. Animated model exports keep the authored tracks without baking the blend. USDZ uses the original full timeline.

### Exporting animation tracks

GLB, glTF and Object JSON export each named range as a separate clip starting at zero. When a range starts or ends between keys, export samples the pose at the boundary. Without named ranges the editor exports one animation for the entire timeline. The exporter counts keys inside overlapping ranges once per clip and allows up to 20,000 such keys, plus the two boundary samples per object and clip. Trim overlapping clips before exporting large projects. Reimporting overlapping clips in sequence can exceed the import limits. Save the fourJS project to keep keys outside the ranges and preserve overlapping intervals.

Skins retain ordered bone references, inverse bind matrices and four joint indices and weights per vertex. Keep the referenced joints in the scene. Bound geometry cannot use mesh modifiers. The project allows 2,000 keys per object, 20,000 total and one hour of animation.

GLB and glTF can preserve up to four named morph targets per mesh, their rest weights and animated weight tracks. The editor stores target positions separately from the base geometry. Each target counts against the vertex budget. Scrubbing a preview leaves the rest weights intact.

## Export choices

| Output          | Scope and trade-offs                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GLB or glTF     | Visible scene hierarchy with supported standard materials, cameras, lights, skinning and named clips. Orthographic cameras need centered bounds for glTF export. The editor writes ordinary geometry and image data. Original Draco, Meshopt and Basis compression settings, mip chains, custom shaders and extension metadata may be lost. Preview lights, viewport helpers and the editor grid are excluded. |
| DRC             | Selected triangle mesh or convertible primitive in local coordinates. The encoder quantizes positions to 16 bits and can write normals, UVs and colors. Vertex order can change. Materials, object transforms, rigs and keyframes stay in the project.                                                                                                                                                         |
| OBJ             | Selected subtree in world coordinates, including supported triangles, lines and points. Uses bind geometry. No companion MTL is produced.                                                                                                                                                                                                                                                                      |
| PLY             | ASCII or little-endian binary world-space mesh data. Lines are excluded. Point draws switch output to a point cloud.                                                                                                                                                                                                                                                                                           |
| STL             | ASCII or binary world-space triangles in the current pose. No color or texture data.                                                                                                                                                                                                                                                                                                                           |
| USDZ            | Visible scene packaged with supported materials and the full timeline. USD import does not restore the editor timeline.                                                                                                                                                                                                                                                                                        |
| Object JSON     | A Three Scene with supported background, environment, fog, geometry, materials, texture data, skeletons and named animation clips. Use project JSON for full editor state.                                                                                                                                                                                                                                     |
| PNG, JPEG, WebM | Export the viewport as PNG, or choose **Render** for a still or VP8 WebM with custom settings. Video requires an available browser encoder.                                                                                                                                                                                                                                                                    |
| Website ZIP     | A player with scene data and local assets. **Include editor** adds the editing page. Extract the ZIP and serve the directory over HTTP.                                                                                                                                                                                                                                                                        |

OBJ, PLY and STL can include hidden geometry. Inspect exported files before sharing them. Save the original project separately when exchanging assets with other tools.

## Size limits

A batch may contain up to 256 files and 64 MiB of source data. ZIP entries share a 64 MiB uncompressed limit. Folder selection and ZIP directories accept up to 4,096 entries before filtering. Folder drops can descend through up to 64 directory levels. A saved project can occupy up to 64 MiB. A scene allows 256 object units, counting each rover assembly and text object as 16 units. Imported geometry may contain up to one million vertices and three million indices across the project. Material images, geometry and keyframes all contribute to the serialized project size.
