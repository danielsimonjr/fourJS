# fourJS scene editor

[Open the editor](https://danielsimonjr.com/fourJS/editor/) and select part of the rover in the viewport or scene list. Choose **File → New scene** to start from an empty grid. **Add** creates a box, sphere, cylinder, cone, torus or plane. You can also duplicate objects, toggle visibility and edit names, transforms and materials in the inspector.

| Action                            | Controls                                                       |
| --------------------------------- | -------------------------------------------------------------- |
| Orbit, pan and zoom               | Drag, right drag and scroll. On a touch screen, drag or pinch. |
| Select, move, rotate and scale    | **Q**, **W**, **E** and **R** or the viewport toolbar          |
| Center a selection                | **F** or double-click the object name in the list              |
| Toggle the grid                   | **G**                                                          |
| Undo and redo                     | **Ctrl/⌘ Z** and **Ctrl/⌘ Shift Z**                            |
| Duplicate and delete              | **Ctrl/⌘ D** and **Delete**                                    |
| Open and save an editable project | **Ctrl/⌘ O** and **Ctrl/⌘ S**                                  |

## Files and storage

Local autosave keeps the last project in the current browser. Save a JSON copy to keep a separate project or move it to another device. Use **File → Open project** or drop the JSON file onto the editor. New scenes, opening a file and loading the sample are undoable until the page reloads.

The editor reads its own version 1 project JSON. Each item describes a primitive or rover assembly, its position, XYZ rotation in degrees, scale, visibility and paint. The 256 KiB file limit and a budget of 256 shapes (16 per rover assembly) bound the work before the editor builds meshes. Objects use positive scale. No code is loaded from project files.

**Export** offers a GLB with the visible objects and their standard materials, a PNG of the viewport, and project JSON. The viewport uses WebGL 2, a fourJS preview shader and soft contact shadows. GLB files exclude the grid, shadows and handles. Lighting in another viewer can differ.

## Local development

From the repository root, run `bun install --frozen-lockfile`, `bun run build` and `bunx vite examples/editor`. Use `bun run editor:build` for the static site. Pages builds it at the project's `editor/` path. The [browser tests](../../tests/browser/scene-editor.spec.ts) run against the standalone production build.

The editor composes fourJS picking, orbit controls, transform controls and the WebGL renderer with `OptionGroup` from `fourJS/ui` and `SceneEditorSession` from `fourJS/ui/editor`. The session owns selection and bounded edit history. The host validates project data and replaces immutable items when edits finish.
