# @fourjs/ui

## 0.6.0

### Minor Changes

- d0181ae: Support named scene revisions, immutable project settings, batch changes with explicit selection, direct history navigation and atomic restoration through the editor entry points.
- bccf2dc: Add `DataTableWidget` (generic sortable, filterable, multi-select virtualized data table with resizable columns and keyboard navigation), `FlameGraphWidget` (deterministic hierarchical profiler flamegraph with self/total time, subtree zoom, search highlighting, and category breakdown), and `HotkeyCheatsheetWidget` (searchable keyboard shortcut cheat sheet & live rebinding editor with canonical chord normalization, conflict detection, and JSON-safe override export/import) to `@fourjs/ui`.
- eb4f4d5: Add reusable, tree-shakeable `DockTabs`, `ContextMenu`, and `PropertyGrid` workbench widgets to `@fourjs/ui`.
- bccf2dc: Add cross-file `EditorBookmarkManager` and built-in pure TypeScript Shell (`sh`/`bash`/`zsh`) and SQL language services (`SHELL_MONARCH_LANGUAGE`, `registerShellLanguage`, `analyzeShellText`, `registerShellLanguageFeatures`, `SQL_MONARCH_LANGUAGE`, `registerSqlLanguage`, `analyzeSqlText`, `formatSqlText`, `registerSqlLanguageFeatures`) to `@fourjs/ui/editor`.
- 924cc19: Add pure-TypeScript built-in CSS language service (`analyzeCssText`, `formatCssText`, `registerCssLanguageFeatures`) to `@fourjs/ui/editor` with live diagnostics, document symbols, document color swatches/presentations, formatting, hover docs, and property/value/at-rule completions.
- 924cc19: Add a built-in pure-TypeScript HTML5 language service (`analyzeHtmlText`, `formatHtmlText`, `registerHtmlLanguageFeatures`) to `@fourjs/ui/editor` with live syntax and duplicate-attribute diagnostics, outline symbols, folding ranges, matching-tag highlights, synchronized open/close tag rename, formatting, hover docs, and tag/attribute/value completions.
- bccf2dc: Add a pure TypeScript language service for JavaScript and TypeScript (`analyzeJsTsText`, `formatJsTsText`, `registerJsTsLanguageFeatures`) to `@fourjs/ui/editor`. It gives live diagnostics, outline symbols, folding ranges, formatting, completions, hover docs, signature help, go-to-definition, highlights and rename without external workers. The `modelRegistry` option publishes live diagnostics for each model of a registry.
- 924cc19: Add a built-in pure-TypeScript JSON language service (`analyzeJsonText`, `formatJsonText`, `registerJsonLanguageFeatures`) to `@fourjs/ui/editor` providing live syntax/schema diagnostics, duplicate-key warnings, outline symbols, formatting, hover docs, and schema-aware completions with zero external dependencies.
- bccf2dc: Add deterministic editor macro recorder/replay registry (`EditorMacroRecorder`, `EditorMacroRegistry`), user snippet library (`SnippetLibrary`, `expandUserSnippet`), and pure TypeScript INI/`.env`/`.properties` language service (`INI_MONARCH_LANGUAGE`, `registerIniLanguage`, `analyzeIniText`, `formatIniText`, `registerIniLanguageFeatures`) to `@fourjs/ui/editor`.
- c706f19: Add pure TypeScript built-in Markdown and Python language services (`analyzeMarkdownText`, `formatMarkdownText`, `registerMarkdownLanguageFeatures`, `analyzePythonText`, `registerPythonLanguageFeatures`) to `@fourjs/ui/editor`.
- bccf2dc: Add hierarchical document outline & breadcrumb controller (`EditorOutlineModel`), unified diff parser/formatter/review session (`parseUnifiedDiff`, `formatUnifiedDiff`, `createUnifiedDiffFromText`, `DiffReviewSession`), and built-in pure-TS XML / SVG / MaterialX / Collada language service (`XML_MONARCH_LANGUAGE`, `XML_LANGUAGE_CONFIGURATION`, `registerXmlLanguage`, `analyzeXmlText`, `formatXmlText`, `registerXmlLanguageFeatures`) to `@fourjs/ui/editor`.
- 924cc19: Wire secondary DOM pointer interactions in `@fourjs/ui/editor`: click-to-fold on gutter chevrons, click-to-jump on sticky scroll headers, click/drag scrolling on the minimap and custom vertical/horizontal scrollbars, and an inline clickable quick-fix lightbulb glyph.
- 73d687b: Add pure TypeScript built-in WGSL & GLSL shader language services (`analyzeShaderText`, `formatShaderText`, `registerShaderLanguageFeatures`) to `@fourjs/ui/editor`.
- bccf2dc: Add multi-tab editor group and split workbench layout models (`EditorTabGroupModel`, `EditorWorkbenchLayout`) and built-in pure TypeScript TOML language registration and language service (`TOML_MONARCH_LANGUAGE`, `TOML_LANGUAGE_CONFIGURATION`, `registerTomlLanguage`, `analyzeTomlText`, `formatTomlText`, `registerTomlLanguageFeatures`) to `@fourjs/ui/editor`.
- bccf2dc: Add multi-model workspace services (`matchUriGlob`, `searchWorkspace`, `replaceInWorkspace`, `queryWorkspaceSymbols`, `collectWorkspaceProblems`) and built-in pure TypeScript YAML language registration and language service (`registerYamlLanguage`, `analyzeYamlText`, `formatYamlText`, `registerYamlLanguageFeatures`) to `@fourjs/ui/editor`.
- eb4f4d5: Add the reusable `ColorRampEditor` studio widget to `@fourjs/ui`.
- eb4f4d5: Add reusable `NumberInput`, `ColorPicker`, and `TreeView` scene-inspector widgets to `@fourjs/ui`.

  Fix sliders so End reaches a maximum that aligns with the decimal step, such as 1.5 with a minimum and step of 0.05.

- bccf2dc: Add tree-shakeable studio widgets `LightRigWidget` (with `kelvinToLinearRgb` and `LIGHT_RIG_PRESETS`), `EnvironmentMapWidget`, and `AnimationClipPlayerWidget` to `@fourjs/ui`.
- bccf2dc: Add tree-shakeable studio widgets `TexturePreviewWidget`, `MaterialSwatchWidget`, and `CameraRigWidget` (plus `focalLengthToVerticalFovDeg`, `verticalFovDegToFocalLength`, and `MATERIAL_SWATCH_PRESETS`) to `@fourjs/ui`.
- eb4f4d5: Add tree-shakeable application chrome widgets (`MenuBar`, `StatusBar`, and `BreadcrumbBar`) to `@fourjs/ui` with WAI-ARIA roles, keyboard navigation, and zero bundle impact on unused consumers.
- bccf2dc: Add tree-shakeable `NodeGraphWidget`, `KeyframeDopeSheet`, and `LogConsoleWidget` studio authoring widgets to `@fourjs/ui`.
- 3c7ec8c: Auto-detect `(prefers-reduced-motion: reduce)` in `installAccessibilityMirror`, add `onReducedMotionChange` and `effectiveTransitionDuration` helpers to `@fourjs/ui`, and add safe zero-`innerHTML` GFM pipe tables, bullet/ordered lists, and italic spans to `@fourjs/ui/editor`'s `renderMarkdownToElement`.
- eb4f4d5: Add tree-shakeable `VectorInput`, `CurveEditorWidget`, and `SplitPane` scene-authoring and layout widgets to `@fourjs/ui`.
- eb4f4d5: Add tree-shakeable `TimelineWidget`, `CommandPalette`, and `AccordionSection` workspace authoring widgets to `@fourjs/ui`.
- eb4f4d5: Add tree-shakeable `Toolbar`, `ToastHost`, and `AssetGrid` studio workbench widgets to `@fourjs/ui`.
- bccf2dc: Add `TransformInspectorWidget` (position, synchronized XYZ Euler & quaternion rotation, uniform-locked scale, snapping, and `@fourjs/scene` `Node` binding), `LayerMatrixWidget` (named 32-bit layer bitmask and symmetric N x N collision matrix with keyboard navigation), and `ViewportHudWidget` (camera view presets, shading & gizmo controls, snapping flags, deterministic rolling telemetry, and hit-testable overlay regions) to `@fourjs/ui`.

### Patch Changes

- d29bcde: Mirror editor widget entries and values for assistive technology. Preserve tab change indices during nested closes and stop widget notifications after disposal.
- dce1186: Speed up HTML closing tag suggestions while an opening tag is incomplete.
- 634396b: Rename JavaScript and TypeScript values and types separately. Publish live editor markers only while a model has a served language, and clear them when the last attachment or the language service is released.
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ecdc9b9]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/scene@0.4.0
  - @fourjs/math@0.4.0
  - @fourjs/text@1.1.0
  - @fourjs/input@0.3.5
  - @fourjs/core@0.2.2

## 0.5.0

### Minor Changes

- 152eb88: Add `SceneEditorSession` to the dedicated UI editor entry points. Scene editors can share selection, project edits and bounded undo and redo history across the viewport, outliner and inspector.

### Patch Changes

- Updated dependencies [5b7d2f5]
  - @fourjs/text@1.0.2
  - @fourjs/input@0.3.4

## 0.4.0

### Minor Changes

- 010b587: Add standalone code and diff editors through the dedicated UI editor entry points. Applications can opt into syntax highlighting, language providers, keyboard editing, accessible browser widgets, and side-by-side or inline diffs without loading the editor in the default UI entry point.

### Patch Changes

- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/input@0.3.3
  - @fourjs/math@0.3.1
  - @fourjs/scene@0.3.1
  - @fourjs/text@1.0.1

## 0.3.0

### Minor Changes

- f34d601: Mount fourJS controls in a browser with an optional theme, editable inputs, keyboard navigation, and pointer gestures. The browser view preserves widget ownership and can share the application's display clock.
- 0137e43: Add native tabs, option groups, async content, dialogs, banners, notifications and floating windows. Toggle and Tooltip now support application-controlled updates.

### Patch Changes

- Updated dependencies [4699504]
- Updated dependencies [d07084d]
- Updated dependencies [c174b6d]
- Updated dependencies [e434ce0]
- Updated dependencies [075fa77]
- Updated dependencies [2b1160e]
- Updated dependencies [1ca3ec0]
- Updated dependencies [8dbf01c]
- Updated dependencies [cd754e0]
- Updated dependencies [9868dad]
  - @fourjs/scene@0.3.0
  - @fourjs/text@1.0.0
  - @fourjs/input@0.3.2
  - @fourjs/core@0.2.1

## 0.2.4

### Patch Changes

- Updated dependencies [549a097]
  - @fourjs/text@0.3.0
  - @fourjs/input@0.3.1

## 0.2.3

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
- Updated dependencies [1af4947]
  - @fourjs/math@0.3.0
  - @fourjs/input@0.3.0
  - @fourjs/core@0.2.0
  - @fourjs/scene@0.2.1
  - @fourjs/text@0.2.2

## 0.2.2

### Patch Changes

- @fourjs/input@0.2.1
  - @fourjs/text@0.2.1

## 0.2.1

### Patch Changes

- 15a5021: Compile compatible static draws once with `compileStaticBatch`. Cache environment filter samples and avoid redundant layout writes.

## 0.2.0

### Minor Changes

- dab3949: Accept registered physics world options, managed input and GPU context preferences in Application. Add typed wheel, double-click, gamepad and two-pointer events for scene nodes.
  Add indexed scene snapshots, an oblique camera, viewport depth clears and expanded accessibility state.
- d7c6f82: Add Chart and Gauge widgets for bounded waveform history and instrument dials.
- 63a5d79: Add TextInput, ScrollView, List, VirtualList, Menu, Tooltip and EmbeddedViewport with skin-driven display and host-supplied timing.
- 2edbb85: Expose word spacing and vertical alignment on Text and Label. Preserve these controls, wrapping widths, sprite frames and UV transforms across scene reloads.
- 04ec19b: Add equal-track grids, parent-edge constraints, percentage lengths, RTL placement and device-pixel sizing for retained UI.

### Patch Changes

- 3b42c1d: Add vertical alignment and word spacing to text layout. Single-style Text and Label nodes now use layoutPlainText to avoid loading span validation in plain UI bundles.
- Updated dependencies [dab3949]
- Updated dependencies [87e6418]
- Updated dependencies [cd06bfb]
- Updated dependencies [d628bfb]
- Updated dependencies [efa334e]
- Updated dependencies [f6f1f5e]
- Updated dependencies [53cd36a]
- Updated dependencies [9ab8d2b]
- Updated dependencies [8977dbc]
- Updated dependencies [1e832da]
- Updated dependencies [599e76b]
- Updated dependencies [e75111f]
- Updated dependencies [f65fdf3]
- Updated dependencies [6a08ac1]
- Updated dependencies [479d9d7]
- Updated dependencies [b3d89fb]
- Updated dependencies [5c5f11b]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [de116a3]
- Updated dependencies [51c6f52]
- Updated dependencies [40436fb]
- Updated dependencies [c5e1617]
- Updated dependencies [1a3ddbc]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [60fa128]
- Updated dependencies [62db26d]
- Updated dependencies [37d1f40]
- Updated dependencies [3404113]
- Updated dependencies [2645d42]
- Updated dependencies [0d431a3]
- Updated dependencies [e74b6aa]
- Updated dependencies [aa86b77]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [a86cb3a]
- Updated dependencies [7a843da]
- Updated dependencies [987525a]
- Updated dependencies [4d1eb4f]
- Updated dependencies [8d7cdee]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [3b42c1d]
- Updated dependencies [04a47db]
- Updated dependencies [fad9ac2]
- Updated dependencies [bb4b754]
- Updated dependencies [3757d34]
- Updated dependencies [bc92d43]
- Updated dependencies [0f34a78]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [436e739]
- Updated dependencies [90374cb]
- Updated dependencies [ccabb2c]
- Updated dependencies [42b4657]
- Updated dependencies [8288366]
- Updated dependencies [64ecb31]
- Updated dependencies [acf1203]
- Updated dependencies [690d74f]
- Updated dependencies [82d6435]
- Updated dependencies [708f920]
- Updated dependencies [9d390e6]
- Updated dependencies [d737f89]
- Updated dependencies [6d30c13]
- Updated dependencies [594f30a]
- Updated dependencies [6f0d953]
- Updated dependencies [2e58336]
- Updated dependencies [521887e]
- Updated dependencies [04d12d2]
- Updated dependencies [1f5ad29]
- Updated dependencies [53439f5]
- Updated dependencies [4caa719]
- Updated dependencies [3bff3e4]
- Updated dependencies [c36bec7]
- Updated dependencies [84492cc]
- Updated dependencies [aa86b77]
- Updated dependencies [016a825]
- Updated dependencies [3f6e4d3]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [0890d0d]
- Updated dependencies [8f28e96]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [bd578b4]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [14fb2da]
- Updated dependencies [1c8f77c]
- Updated dependencies [99938b6]
- Updated dependencies [3f2c800]
- Updated dependencies [2f7db75]
- Updated dependencies [3d4f60d]
- Updated dependencies [880688c]
- Updated dependencies [eb72dc6]
- Updated dependencies [0511928]
- Updated dependencies [385daef]
- Updated dependencies [61c27a4]
- Updated dependencies [e70ded2]
- Updated dependencies [397efa8]
- Updated dependencies [1e91092]
- Updated dependencies [7c990a9]
- Updated dependencies [e4ab01d]
- Updated dependencies [8977dbc]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [0caebd6]
- Updated dependencies [9ef0c7f]
- Updated dependencies [1809980]
- Updated dependencies [4e608c3]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [9283d64]
- Updated dependencies [8759866]
- Updated dependencies [24861ec]
- Updated dependencies [dc61c0f]
- Updated dependencies [9f0d232]
- Updated dependencies [2736fd4]
- Updated dependencies [5db9356]
- Updated dependencies [bc5a02e]
- Updated dependencies [522494b]
- Updated dependencies [92f5f68]
- Updated dependencies [1c15040]
- Updated dependencies [009f724]
- Updated dependencies [db3de47]
- Updated dependencies [e618f35]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [55dfb53]
- Updated dependencies [397b378]
- Updated dependencies [1fb4f64]
- Updated dependencies [2306dc3]
- Updated dependencies [6f7ed42]
  - @fourjs/input@0.2.0
  - @fourjs/scene@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0
  - @fourjs/text@0.2.0

## 0.1.0

### Minor Changes

- b3ec9d6: §81 tokens for the five remaining extension points: `ASSET_LOADERS`, `SHADER_OPERATORS`, `UI_CONTROLS`, `EDITOR_TOOLS` (host-side, umbrella), and `COMPUTE_WORKLOADS`, each with a named registry. The umbrella re-exports the same objects.
- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.

### Patch Changes

- Updated dependencies [5737b7e]
- Updated dependencies [3f48b1d]
- Updated dependencies [d9347f2]
  - @fourjs/text@0.1.0

## 0.0.1

### Patch Changes

- Updated dependencies [13748d1]
  - @fourjs/scene@0.0.1
  - @fourjs/input@0.0.1
