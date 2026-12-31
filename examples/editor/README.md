# fourJS scene editor

[Open the editor](https://danielsimonjr.com/fourJS/editor/) from the [fourJS homepage](https://danielsimonjr.com/fourJS/). Pick a rover part to start editing or choose **File → New scene**. Use the right-hand tabs for the object list, project options and local settings. On a phone these appear below the viewport.

## Install the web app

Open [fourJS Editor](https://danielsimonjr.com/fourJS/editor/) online once. Open **File** and look for **Available offline** before you disconnect. If the files are still downloading, close and reopen the menu to check again. The editor caches its own build, including codecs, fonts and the files needed for website export.

- In Chrome or Edge, choose **File → Install fourJS Editor…** when offered, or use the browser's install command.
- On iPhone or iPad, open the editor in Safari, choose **Share → Add to Home Screen** and enable **Open as Web App** if prompted. Open the installed app online once and check its offline status.
- When **Update available** appears, save your work, close all editor tabs and app windows, then reopen the editor. Updates never reload an active scene automatically.

Installation and offline storage depend on browser support, available space and site permissions. The production build needs HTTPS or localhost. The Vite development server and websites exported from a project do not register the editor's service worker.

## Run the Electron app

The desktop app includes the same editor and opens without a server or network connection. To build it from a checkout, use Node.js 22.12 or newer with npm and the Bun version in the root package manifest. Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run build
npm ci --prefix examples/editor/desktop --ignore-scripts
bun run editor:desktop
```

The first run downloads the Electron runtime. Electron and its packaging tools have a separate lockfile in [desktop](desktop/). The fourJS packages and web builds do not install them.

- Run `bun run editor:package` to build a desktop bundle for the current system under `dist/desktop/`. Keep the whole output folder together. On macOS, build on a Mac and open the resulting application bundle.
- To target Windows x64 from another system, run `bun run editor:build` followed by `npm --prefix examples/editor/desktop run package -- win32 x64`. Supported targets are `linux`, `win32` and `darwin` with `x64` or `arm64`. Local bundles have no publisher signature or automatic update service.
- Run `bun run editor:test-desktop` on a machine with a graphical display to check the desktop file policy, WebGL 2 startup, project export and restoration after relaunch.

The desktop window runs a sandboxed renderer on a local origin. It serves bundled files, keeps Node.js APIs in the main process and asks where to save each export. Documentation links open in the system browser.

**Keep a project file.** Each desktop profile or browser storage area has its own autosave. Use **File → Save project** and **File → Open project…** to move a scene between apps or keep a backup before clearing site data. No project sync service is involved.

## Make a scene

1. Choose **Add → Box**. Drag the colored transform handles or change the X, Y and Z values in the inspector. Drag an axis letter to adjust its value. Hold Shift for smaller steps.
2. Open **Geometry** to change dimensions and subdivisions. **Convert to mesh** turns a parametric shape into editable buffers. Undo restores the parameters. Mesh tools include centering, normals, tangents, vertex merging, simplification, tessellation and UV unwrapping. Some operations require triangle geometry, UVs or a small enough mesh.
3. Choose a color and finish in **Material**. Further down, choose a material model and image maps or edit a validated fourJS shader graph. **Project → Resources** copies geometry or materials from another object. To reuse just one image, pick a texture source and destination and choose **Assign texture**. Use **Texture maps → Texture coordinates** to adjust [UV sets, repeat, rotation and filtering](FORMATS.md#uv-sets-and-sampling) for each map.
4. Add a light and select **Realistic** in the shading menu. In **Project**, adjust the background, environment, fog, shadows, tone mapping and exposure. The other viewport modes include material preview, solid, normals and wireframe.
5. Add a camera, adjust its projection and click **Look through camera**. Return to the editor camera from the inspector or the viewport camera menu. **View** includes immersive AR and VR on compatible devices with WebXR support and a secure origin.

Drag the divider to resize the desktop inspector. Double-click it to restore the default width. Use **Settings** to control helpers, grid, statistics and snapping. Move, rotation and scale steps of zero disable snapping. The keyboard shortcuts section can rebind single-key commands. English, Persian, French, Japanese, Korean and Chinese are available for editor controls. User content and some technical diagnostics retain their original language.

## Work with objects

Drag an object onto another object to parent it, or onto the Scene heading to move it to the root. Use **Object → Parent** for the same operation without dragging. Ctrl or ⌘ click extends a selection. Grouping, duplicating, pasting and deleting include descendants and create one history entry per operation. A parent change that would introduce shear or a cycle is refused. Reparenting animated objects preserves poses at sampled key times. Interpolation between keys can differ under a rotating or scaling parent.

Choose **Add → Sprite** for a camera-facing image. Set **Center X** and **Center Y** in **Geometry** to place its pivot. The default (0.5, 0.5) places it in the middle and (0, 0) places it at the lower left. In **Advanced material**, assign a **Color map** and adjust **Screen rotation**. Set the tint to white to keep the original colors. Turn off **Size attenuation** to keep a constant apparent size as the camera moves closer or farther away. The viewport and published player face each sprite toward the active camera.

| Action                           | Default control                   |
| -------------------------------- | --------------------------------- |
| Orbit, pan, zoom                 | Drag, right drag, scroll or pinch |
| Select, move, rotate, scale      | Q, W, E, R                        |
| Focus selection                  | F or double-click an object name  |
| Toggle the grid                  | G                                 |
| Group, ungroup                   | Ctrl/⌘ G, Ctrl/⌘ Shift G          |
| Copy, cut, paste                 | Ctrl/⌘ C, X, V                    |
| Duplicate, delete                | Ctrl/⌘ D, Delete                  |
| Undo, redo                       | Ctrl/⌘ Z, Ctrl/⌘ Shift Z          |
| Open, save, import               | Ctrl/⌘ O, S, I                    |
| Key transforms and morph weights | K                                 |
| Play, stop                       | P, Escape                         |

## Animate and render

Select a shape and click **Add keyframe** at zero seconds. Set the clock to two seconds, move the shape, then add another key. Drag the playhead to preview the motion, or jump between keys. Use **Stop** to return to the editable scene. **Project → Animation** sets duration, speed and looping. The **Camera move** template is a working example.

- With two or more keys, jump to the earlier key and open **Transform curves** in Properties. Choose **Linear**, **Hold** or **Cubic** for the position or scale interval that starts there. A new cubic starts and ends at rest. Set **Out / s** on the first key and **In / s** on the next to change each axis’s slope in local units per second. The two sides of a key are independent. To make a box rise and return to its starting height in two seconds, add identical keys two seconds apart and set the outgoing Y slope to 4 and the incoming Y slope to −4. The box reaches two units above its start halfway through.
- Click **Animation tracks** at the right end of the timeline. Each row shows the selected object's keys. On imported tracks a vertical step shows an instantaneous change. Position tracks with jumps omit the motion path. Click a graph to seek or use the left and right arrow keys on it to jump between key times and the ends of the range. Hover over **Position** or turn on **Motion path** to see the path in the parent object's coordinate system. The dots include the range endpoints.
- To edit a rigged FBX, use **File → Import model…**, select the model and its textures together, then choose a take in **Project → Animation**. Select a bone to scrub its keys or a mesh to edit its blend weights. **Save project** keeps the keys and clip names. For a layered mix, use **Export → GLB (bake layers)**. See [FBX animation limits](FORMATS.md#fbx-takes).
- Open **Animation clips** beside the timeline. Drag across the full ruler to create a range, select a name to play that range or click its band to seek. The ruler shows the selected object's keys. Both ends of every clip stay editable over the full project duration. Drag an edge to trim or extend it. The edge snaps to nearby keys or clip boundaries. Hold Alt for millisecond placement or press Escape before releasing to cancel.
- Focus an edge and use an arrow key to move it by one millisecond, or Shift and an arrow key for a tenth of a second. **Split at playhead** keeps both halves and selects the next one in playback order. **Move clip up** and **Move clip down** change the order of clips in the project and in model exports. These actions leave object keys at their original times.
- In **Project → Animation**, use the key buttons beside the start and end fields to capture the exact playhead time. Alternatively, enter a clip name, start and end in project seconds and choose **Add clip**. Choose a clip to limit playback, scrubbing and video rendering. **Update clip** changes its name or bounds. **Delete clip** removes the range and layers that reference it. The keys stay on the timeline. Choose **Full timeline** to access all keys. A negative speed plays backward, and zero holds the pose.
- To blend two motions, create two named ranges. Select the base clip in **Project → Animation**, choose the other clip under **New layer source** and click **Add layer**. Set **Start weight** to 0 and **End weight** to 1 for a fade into the second motion. Equal weights give a steady blend. Set **Source start** to 1 and **Source end** to 0 to run that source backward.
- Use **Edit targets** beside **Layer target** to select several objects for one layer. For example, check both shoulder joints and turn on **Include descendants** to animate both arms down to the fingertips. Choose **Apply targets** to save the selection or **All animated objects** in the main list to clear it.
- To add a head turn while a character walks, select the animated head under **Layer target** and choose **Add motion** under **Layer mode**. The turn is measured from the start of the source clip. The walk keeps its own color, opacity and visibility.
- In **Scene**, **Edit base clip** mutes the layers for key edits. **Preview layers** turns them back on. This choice affects project saves, rendered video and the website player. **Stop** restores the static scene for editing. To share the blend, choose **Export → GLB (bake layers)** or **GLTF (bake layers)**. These options turn enabled layers into transform and morph tracks for every named clip. They use static visibility and material settings. Ordinary model exports keep the original tracks. Save the project to retain editable layers. See [clip layers and exchange](FORMATS.md#clip-layers).
- On a mesh with morph targets, change a weight and press **K** to key the blend alongside the transform. Drag the playhead to preview the blend. **Stop** restores the editable pose. Remove weight keys before baking the targets into the mesh.

Use **Scripts** on an object for interactive behavior. The [scripting guide](SCRIPTING.md) describes the available object methods and events. Loading or saving projects never runs scripts. Playback, still rendering and video export ask for permission before running project code in an isolated worker. Allow only code you trust. Cancel to preview the keyframes alone.

**Render → Image** creates a PNG or JPEG at a chosen size. Choose **Path traced (CPU)** under Shading to sample triangle surfaces using 1 to 128 samples per pixel. The tracer uses the scene background, environment lighting and distance fog. On triangle meshes it also reads color, alpha, normal, bump, displacement, emission, specular, occlusion, light, roughness and metalness maps. **Basic** material keeps its unlit color. Shared decoded maps count once against the 64 MiB render budget. Rotate the environment separately to move reflections while keeping the background in place. Try a small image first. More samples reduce noise and take longer. The tracer accepts up to 500,000 visible triangles. See the [rendering differences](COVERAGE.md#differences-to-consider-when-moving-a-project) before choosing a mode.

**Render → Video** samples the animation into WebM using the browser's VP8 encoder. It requires WebCodecs support. Viewport screenshots remain available in **Export**.

## Save, import and share

- **Save project** downloads a portable version 2 JSON document. Earlier version 1 projects still open. To replace the scene, open a project or drop it onto the viewport. The **File** menu also has editable camera, material, particle, scripting and interactive examples.
- **Import model** adds objects to the active scene. Select local companion files together. To preserve relative paths, use **Import model folder**, drop a folder in a supported browser or choose a ZIP. See [formats and interoperability](FORMATS.md) for supported inputs and export behavior.
- **Publish website** downloads a ZIP containing a player, project and local assets. Enable **Project → Publish → Include editor** for an editable website. Extract the ZIP and serve the directory over HTTP or HTTPS. In the exported editor, use **Save project** before reloading. The website always opens its bundled scene. This command does not upload files to a host.
- Local autosave uses browser storage, with IndexedDB for large scenes. **Settings → History** jumps to an earlier revision or clears the undo list. The session retains up to 100 undo steps. **Keep history** saves small histories across reloads, subject to browser quotas. The status tooltip reports when history could not be stored. Save a separate file before clearing site data.

Each JSON file can use up to 64 MiB. A project allows up to 256 weighted objects, with each rover assembly or text object counting as 16. Imported buffers share limits of one million vertices and three million indices. There are 20,000 transform keys per project and 2,000 per object. Positive scales are required. Image, script and individual operation limits protect the browser from excessive allocations. Keep the original scene file when exchanging data through another format.

## Implementation and checks

The editor uses `fourJS/ui` controls, `SceneEditorSession` and `createEditor` from `fourJS/ui/editor`, native fourJS scene objects, renderers and file loaders. See the [coverage notes](COVERAGE.md) for differences from the reference editor. There is no Three.js runtime, package or CDN import.

From the repository root, run `bun install --frozen-lockfile`, `bun run build` and `bunx vite examples/editor`. Run `bun run editor:build` for the production build, including the manifest needed for website export. The Pages workflow installs the result at `/fourJS/editor/`.

Run `bun run test:suites tests/integration/editor- tests/integration/scene-editor-` for the model and renderer checks. After `bun run examples:build`, run `bunx playwright test --project=chromium scene-editor editor-workspace editor-playback` for browser workflows.
