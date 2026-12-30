# fourJS scene editor

[Open the editor](https://danielsimonjr.com/fourJS/editor/) from the [fourJS homepage](https://danielsimonjr.com/fourJS/). Pick a rover part to start editing or choose **File → New scene**. Use the right-hand tabs for the object list, project options and local settings. On a phone these appear below the viewport.

## Make a scene

1. Choose **Add → Box**. Drag the colored transform handles or change the X, Y and Z values in the inspector. Drag an axis letter to adjust its value. Hold Shift for smaller steps.
2. Open **Geometry** to change dimensions and subdivisions. **Convert to mesh** turns a parametric shape into editable buffers. Undo restores the parameters. Mesh tools include centering, normals, tangents, vertex merging, simplification, tessellation and UV unwrapping. Some operations require triangle geometry, UVs or a small enough mesh.
3. Choose a color and finish in **Material**. Further down, choose a material model and image maps or edit a validated fourJS shader graph. **Project → Resources** copies geometry or materials from another object. To reuse just one image, pick a texture source and destination and choose **Assign texture**.
4. Add a light and select **Realistic** in the shading menu. In **Project**, adjust the background, environment, fog, shadows, tone mapping and exposure. The other viewport modes include material preview, solid, normals and wireframe.
5. Add a camera, adjust its projection and click **Look through camera**. Return to the editor camera from the inspector or the viewport camera menu. **View** includes immersive AR and VR on compatible devices with WebXR support and a secure origin.

Drag the divider to resize the desktop inspector. Double-click it to restore the default width. Use **Settings** to control helpers, grid, statistics and snapping. Move, rotation and scale steps of zero disable snapping. The keyboard shortcuts section can rebind single-key commands. English, Persian, French, Japanese, Korean and Chinese are available for editor controls. User content and some technical diagnostics retain their original language.

## Work with objects

Drag an object onto another object to parent it, or onto the Scene heading to move it to the root. Use **Object → Parent** for the same operation without dragging. Ctrl or ⌘ click extends a selection. Grouping, duplicating, pasting and deleting include descendants and create one history entry per operation. A parent change that would introduce shear or a cycle is refused. Reparenting animated objects preserves poses at sampled key times. Interpolation between keys can differ under a rotating or scaling parent.

| Action                      | Default control                   |
| --------------------------- | --------------------------------- |
| Orbit, pan, zoom            | Drag, right drag, scroll or pinch |
| Select, move, rotate, scale | Q, W, E, R                        |
| Focus selection             | F or double-click an object name  |
| Toggle the grid             | G                                 |
| Group, ungroup              | Ctrl/⌘ G, Ctrl/⌘ Shift G          |
| Copy, cut, paste            | Ctrl/⌘ C, X, V                    |
| Duplicate, delete           | Ctrl/⌘ D, Delete                  |
| Undo, redo                  | Ctrl/⌘ Z, Ctrl/⌘ Shift Z          |
| Open, save, import          | Ctrl/⌘ O, S, I                    |
| Add a transform key         | K                                 |
| Play, stop                  | P, Escape                         |

## Animate and render

Select a shape and click **Add keyframe** at zero seconds. Set the clock to two seconds, move the shape, then add another key. Drag the playhead to preview the motion, or jump between keys. Use **Stop** to return to the editable scene. **Project → Animation** sets duration, speed and looping. The **Camera move** template is a working example.

Use **Scripts** on an object for interactive behavior. The [scripting guide](SCRIPTING.md) describes the available object methods and events. Loading or saving projects never runs scripts. Playback and video rendering ask for permission before running project code in an isolated worker. Allow only code you trust. Cancel to preview the keyframes alone.

**Render → Image** creates a PNG or JPEG at a chosen size. Choose **Path traced (CPU)** under Shading to sample triangle surfaces using 1 to 128 samples per pixel. Try a small image first. More samples reduce noise and take longer. The tracer accepts up to 500,000 visible triangles. See the [rendering differences](COVERAGE.md#differences-to-consider-when-moving-a-project) before choosing a mode.

**Render → Video** samples the animation into WebM using the browser's VP8 encoder. It requires WebCodecs support. Viewport screenshots remain available in **Export**.

## Save, import and share

- **Save project** downloads a portable version 2 JSON document. Earlier version 1 projects still open. To replace the scene, open a project or drop it onto the viewport. The **File** menu also has editable camera, material, particle, scripting and interactive examples.
- **Import model** adds objects to the active scene. Select local companion files together or use a ZIP. See [formats and interoperability](FORMATS.md) for supported inputs and export behavior.
- **Publish website** downloads a ZIP containing a player, project and local assets. Enable **Project → Publish → Include editor** for an editable website. Extract the ZIP and serve the directory over HTTP or HTTPS. In the exported editor, use **Save project** before reloading. The website always opens its bundled scene. This command does not upload files to a host.
- Local autosave uses browser storage, with IndexedDB for large scenes. **Settings → History** jumps to an earlier revision or clears the undo list. The session retains up to 100 undo steps. **Keep history** saves small histories across reloads, subject to browser quotas. The status tooltip reports when history could not be stored. Save a separate file before clearing site data.

Each JSON file can use up to 64 MiB. A project allows up to 256 weighted objects, with each rover assembly or text object counting as 16. Imported buffers share limits of one million vertices and three million indices. There are 20,000 transform keys per project and 2,000 per object. Positive scales are required. Image, script and individual operation limits protect the browser from excessive allocations. Keep the original scene file when exchanging data through another format.

## Implementation and checks

The editor uses `fourJS/ui` controls, `SceneEditorSession` and `createEditor` from `fourJS/ui/editor`, native fourJS scene objects, renderers and file loaders. See the [coverage notes](COVERAGE.md) for differences from the reference editor. There is no Three.js runtime, package or CDN import.

From the repository root, run `bun install --frozen-lockfile`, `bun run build` and `bunx vite examples/editor`. Run `bun run editor:build` for the production build, including the manifest needed for website export. The Pages workflow installs the result at `/fourJS/editor/`.

Run `bun run test:suites tests/integration/editor- tests/integration/scene-editor-` for the model and renderer checks. After `bun run examples:build`, run `bunx playwright test --project=chromium scene-editor editor-workspace editor-playback` for browser workflows.
