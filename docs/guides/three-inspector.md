# Three.js inspector operations

The r187 inspector combines seven tabs with a renderer profiler and optional color-grading and shader-graph editors. FourJS exposes live parameter editing from `fourJS/diagnostics`. Its existing diagnostics APIs provide measurements for other tools.

| r187 operation                                                                                                                    | fourJS coverage                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open a parameter group, change a number with a slider or keyboard, toggle a property, select a named value or run a button action | `ParameterInspector` binds native DOM controls to getters, setters and commands. The browser comparison edits camera zoom, visibility and layer masks against the actual r187 Parameters tab. Call `refresh()` after external updates. |
| Inspect render and compute timings and memory graphs                                                                              | Native statistics and resource readers expose counters. The interactive performance and memory tabs and their per-pass breakdowns remain open.                                                                                         |
| Record, clear, inspect and export frame calls by hierarchy or count                                                               | Native replay records simulation state. A renderer call timeline remains open.                                                                                                                                                         |
| Browse a shader output, split the viewer or maximize it                                                                           | Native texture helpers and slice sampling cover resource visualization. The inspector output browser and split-view controls remain open.                                                                                              |
| Filter console levels and copy messages                                                                                           | Native validation and warnings produce messages. A filterable console tab remains open.                                                                                                                                                |
| Persist settings, switch profiler backend or edit a color grade or shader graph                                                   | Inspector settings and extension editor interactions remain open.                                                                                                                                                                      |
| Edit text or color fields, drag a numeric scrubber, rename or hide individual controllers                                         | These additional r187 parameter controls remain open.                                                                                                                                                                                  |

```ts
import { ParameterInspector } from "fourJS/diagnostics";

const panel = new ParameterInspector(container, "Camera");
panel.addNumber(
  "Zoom",
  () => camera.zoom,
  (value) => {
    camera.zoom = value;
    camera.updateProjectionMatrix();
  },
  { min: 0.25, max: 4, step: 0.25 },
);
panel.addBoolean(
  "Visible",
  () => mesh.visible,
  (value) => {
    mesh.visible = value;
  },
);
panel.addAction("Reset", () => {
  camera.zoom = 1;
  camera.updateProjectionMatrix();
});
```

`dispose()` disconnects the panel's input handlers and removes its DOM subtree. The host and application objects retain their ownership. [Browser comparison](../../tests/browser/inspector-parameters.spec.ts) · [Control lifecycle tests](../../packages/fourjs/tests/inspector-parameters.test.ts)
