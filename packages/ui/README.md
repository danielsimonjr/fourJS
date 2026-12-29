# @fourjs/ui

Retained-mode UI at §113a's MVP tier. Part of [fourJS](../../README.md).

Implements the MVP tier of §73–75 in [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 11. Widgets are scene nodes; **widgets do not draw themselves** — the dependency matrix gives this package `core`, `math`, `scene`, `input`, and `text` (no `render`, `materials`, or `geometry`), so a widget owns hierarchy, size, hit area, and state, and the application supplies the pixels through the `WidgetSkin` seam.

## What's here

- **`UIWidget`** — the base class: layout box, insets (`Insets` / `applyInsets`), state snapshots (`WidgetStateSnapshot`, `WidgetStateChangeEvent`), focus (`focusedWidget`, `UIFocusEvent`; one focused widget per scene root), accessibility data (`WidgetAccessibility` — `tabIndex` drives the traversal; `role`/`label`/`description` are projected by the DOM mirror), convenience `label` / `role` accessors, and the `UI_LAYOUT_AUTHORITY` transform authority.
- **`Panel`** — container with `absolute`, `stack`, and `flex` layout (`PanelLayout`, `LayoutDirection` / `LayoutAlign` / `LayoutJustify`); §74's anchor mode ships as the per-child anchor/pivot/offset triple honored by absolute layout.
- **`Label`** — text measured with `@fourjs/text`'s glyph atlas.
- **`Button`** — §72 click → `uiactivate` (`WidgetActivateEvent`), and §75's Enter/Space activation on the focused button (`source: "keyboard"`); `activate()` stays public for programmatic use, and `willActivate()` is the hook a control whose activation _means_ something overrides.
- **`Toggle` / `Checkbox` / `RadioButton`** (2026-08-07, A-12) — checkable controls over `CheckableWidget`: activation flips (or, for a radio, sets) `checked`, which rides `WidgetStateSnapshot.checked` and `uistatechange`. A radio group is a **name** (`group`), scoped to the tree and resolved by a walk (`collectRadioGroup`, `checkedRadio`); arrow keys move and check within it.
- **`Slider`** (A-12) — a range (`min`/`max`/`step`) and a `value` with `fraction` for the skin; §72 press-and-drag through the hit point (transformed by the widget's own world matrix) and §75 arrow/Home/End keys. Emits `uivaluechange`.
- **`ProgressIndicator`** (A-12) — an output, not a control: clamped `value`, `fraction`, `indeterminate`; not interactive, not focusable.
- **`ImageWidget`** (A-12) — a box, a §79 logical `source` key, and a supplied natural size that becomes §74's intrinsic image size. Named with the suffix because `Image` is a browser global; its document type is `ui:image`.
- **`CanvasViewWidget`** (RFC 0004, 2026-08-29) — §73's canvas view, skin-drawn: the widget owns its box, a supplied device-pixel `resolution` (so `pixelWidth`/`pixelHeight` name the backing size in texels), and a monotonic `contentVersion` bumped by `invalidate()`; the `WidgetSkin` owns the §77a `CanvasTexture` and repaints through `onContentChange`. Document type `ui:canvas-view` — box and resolution only, painted pixels are never serialized (§77a).
- **`collectPickables`** — bridges a widget tree into `@fourjs/input`'s §71 picking.
- **Keyboard navigation (§75)** — `installKeyboardTraversal` (Tab / Shift-Tab over the widget tree), `collectFocusOrder` (scene order, sorted by `accessibility.tabIndex`; negative opts out), and `keyboardFocusTarget` — the resolver `@fourjs/input`'s `KeyboardInput` takes, which is how keys reach the focused widget without `input` ever depending on `ui`.
- **Hidden DOM accessibility mirror (§75)** — `installAccessibilityMirror` (opt-in; duck-typed `DocumentLike` so tests inject a fake and browsers pass `window.document`). Projects `role`, `aria-label`, `aria-disabled` / `disabled`, `tabIndex`, and slider/progress `aria-value*`. High contrast writes `data-high-contrast`; `fontScale` writes `font-size` on the mirror, not the canvas; `reducedMotion` is accepted (`prefersReducedMotion()` is the hook for widgets that later animate). `mirror.dispose()` removes the container. Tree-shakes when unused.
- **`WidgetSkin`** — five optional hooks: `onAttach`, `onLayout`, `onStateChange` (any §75 flag, checkedness included), `onContentChange` (a value, an `indeterminate` flag, an image source — content with no layout or state transition), `onDetach`.
- **`UI_STAGED`** — the frozen, dated list of everything §73–75 names that is _not_ implemented; read it before assuming a control exists.

## Editing, scrolling and embedded views (§73)

- `TextInput` handles a single line, grapheme-safe caret movement and selection. Use `select(anchor, caret)` for UTF-16 offsets and `insert(text)` for committed IME or clipboard text. The skin draws the selection and caret.
- `ScrollView` stacks child widgets and clamps `scrollBy(delta)` against measured overflow. Feed wheel or drag distances in logical pixels. The skin clips the content to the viewport and the host restricts picking to that box.
- `List` takes an item array. `VirtualList` takes a count and `itemAt` lookup. Both expose fixed-height `rows()` for the skin, with indices and logical top offsets. Connect row clicks to `choose(index)`. Arrow keys, Home, End and Enter work on the focused list.
- `Menu` adds popup focus and Escape dismissal. `Tooltip` watches its target's focus and hover as the application calls `advance(seconds)` from its display loop.
- `EmbeddedViewport` takes a scene and camera. After layout the skin draws that scene using `viewport()` into a private target and displays it like a canvas view. The application owns the target, camera projection, scene and disposal.

The host supplies callbacks, surfaces and data sources for these widgets. Recreate them when loading an application.

## A working browser interface

Run `bun install` and `bun run build` from the repository root, then `bunx vite examples/ui-demo`. Visit `/controls.html` on the printed origin. The [print editor](../../examples/ui-demo/controls.ts) combines live canvas output with a filterable palette, a draggable shortcuts window, retained tab state, a save dialog and a PNG download.

```ts
import { Button, MessageBoard, Panel, Toggle, mountUI } from "@fourjs/ui";

const root = new Panel();
const notices = new MessageBoard({ placement: "bottom" });
const enabled = new Toggle({ label: "Auto-save" });
const apply = new Button({ label: "Apply settings" });
apply.on("uiactivate", () => {
  const message = enabled.checked ? "Auto-save on" : "Auto-save off";
  notices.show({ message, durationSec: 3 });
});
root.add(enabled, apply, notices);
const view = mountUI(root, document.body);
view.element(apply)?.setAttribute("class", "primary");
// Call view.dispose() when the host goes away.
```

The optional browser view renders text, buttons, checkable controls, ranges, editors and composite controls as ordinary elements. It reconciles the same widgets on the display clock and preserves input elements across updates. It leaves browser text editing, clipboard and composition to the host. `mountUI` supplies the visible accessibility tree, so use it on its own. The hidden mirror is for canvas surfaces. The view never installs a global document or replaces a widget's scene skin.

- With `{ auto: false }`, call `view.update(elapsedSeconds)` from your display loop. It handles layout and advances each tooltip and message board once. Use explicit logical width and height on the parent of a floating window for drag coordinates.
- Style parts using `[data-four="title"]`, `[role="tab"][aria-selected="true"]` and similar selectors. Set `--four-accent`, `--four-surface`, `--four-ink` and `--four-border` on `[data-four="root"]`. Pass `decorate(widget, element)` to assign per-instance classes. Pass `styles: false` to supply your own stylesheet or serve the exported `uiTheme` separately.
- Browser containers use CSS flow. Scene-specific views, charts, images with application-defined asset keys and custom drawing still need application skins. Keep those in a separate scene or canvas as in the print editor. No browser globals are accessed when importing the package.

## Composing an application

Import these controls from `@fourjs/ui` or `fourJS/ui` in the workspace. Published packages use `@danielsimonjr/fourjs-ui` for the UI entry point. The controls also live under the umbrella package's `ui` namespace. They use fourJS widgets, input and layout and can be imported in workers.

```ts
import {
  Await,
  Banner,
  Button,
  FloatingWindow,
  MessageBoard,
  OptionGroup,
  Panel,
  Tabs,
  Toggle,
  Tooltip,
  choose,
} from "@fourjs/ui";

const root = new Panel({ width: 960, height: 640, interactive: false });
const board = new MessageBoard({ placement: "bottom" });
const preferences = new Panel({
  interactive: false,
  layout: { type: "stack", direction: "column", gap: 8 },
});
const model = { grid: true, snap: "Fine" };
const grid = new Toggle({
  label: "Grid",
  checked: model.grid,
  onChange(value) {
    model.grid = value;
  },
});
const snap = new OptionGroup({
  options: ["Fine", "Coarse"],
  selected: model.snap,
  onChange(value) {
    model.snap = value;
  },
});
const pick = new Button({ label: "Choose tool", width: 160, height: 32 });
pick.on("uiactivate", async () => {
  const tool = await choose(root, {
    label: "Tool",
    options: ["Move", "Rotate", "Scale"],
    showTextFilter: true,
    clickBackgroundToClose: true,
  });
  if (tool !== null) board.show({ message: tool, durationSec: 3 });
});
preferences.add(grid, snap, pick);
const summary = new Await({
  value: Promise.resolve("Ready"),
  render: (text) => text,
  onError: () => "Unavailable",
});
const contents = { Preferences: preferences, Info: summary };
const tabs = new Tabs({ contents });
const frame = new FloatingWindow({ title: "Inspector" });
frame.content.add(tabs);
const tip = new Tooltip({ target: pick, text: "Pick an editing tool" });
const banner = new Banner({ content: "Workspace", sticky: true });
root.add(banner, frame, board, tip);
function update(seconds: number) {
  tip.advance(seconds);
  board.advance(seconds);
  root.layout();
}
update(0);
```

- Assign `grid.checked`, `snap.selected`, `tabs.activeTab`, `tip.show` or `tip.text` after construction. Toggle, options and tabs call `onChange` for changed values. A tab keeps the inactive widget mounted. Its wrapper leaves layout, picking and keyboard traversal until reselected. Left, Right, Up, Down, Home and End move through the row.
- Supply `WidgetSkin` implementations to individual parts, including `tabs.strip.buttons`, `frame.header`, `frame.content`, `frame.closeButton`, `frame.grips` and `board.show(...).closerButton`. Use `checked`, `hovered` and `focused` for visual states. Give generated labels an atlas for scene text measurement. Set noninteractive containers to `interactive: false` so that coplanar buttons win picking.
- Add a `Modal` to an absolute overlay, add controls to its `content` and call `open()`. Tab stays inside until `close()` or Escape restores focus. The backdrop accepts tint, blur and optional click dismissal. A choice promise exposes `.dialog` for skins and `.cancel()` for teardown. Filtering preserves original indexes. Use arrows or the paging buttons for long lists and Enter or a click to accept.
- A floating window accepts a title, optional close control, move and resize flags, minimum and maximum sizes, and an optional `WindowStack`. Pass `pointerInput` and a logical `viewport` for pointer capture outside a grip. Arrows on the header move it, Shift with arrows resizes it and Escape closes it. Use `moveTo`, `resizeTo`, `bringToFront`, `close` and `open` from application code.
- A sticky banner pins inside its direct `ScrollView` parent. Return a widget or text from async renderers. `setValue(promise)` replaces outdated requests and `settled` signals completion. Advance the message board and tooltips from the host clock. Set fade durations to zero for reduced motion. Messages accept arbitrary content and a custom closer. Call `dismiss()` to start a manual fade.
- When using the accessibility mirror, call `mirror.syncAll()` after changing the visible hierarchy, including page changes and dialog dismissal. Dispose controls when their owner goes away. Caller-supplied content remains caller-owned. Dismiss outstanding choices, dispose the keyboard traversal and accessibility mirror, and stop advancing the clock on shutdown.

## Grids and edge constraints (§74)

```ts
const root = new GridPanel({ columns: 2, gap: 8, rtl: true });
const status = new ConstraintPanel();
const badge = new Button();
status.add(badge);
status.constrain(badge, { end: 8, bottom: 4, width: "50%", height: 24 });
root.add(status);
layoutDevicePixels(root, 1600, 900, 2);
```

The root now measures 800 × 450 logical pixels. Call `layoutDevicePixels` when the backing size or ratio changes. Keep the camera and input coordinates in logical units. A grid fills equal cells in scene order and skips disabled nodes (`enabled: false`). Auto-sized children stretch. The first cell is on the right in this example. Each panel chooses its own direction and preserves physical padding and margins.

`constrain` replaces the panel's rules for a child. Percentages resolve against the cell or panel content box. Opposing edges override requested sizes and minimum and maximum sizes still apply. The leading edge wins when clamping prevents an exact fit. Intrinsic measurement uses fixed offsets and the child's preferred size before applying percentages. Use a scroll view or a clipping skin for overflow. Recreate these panels and rules in application code when loading a scene.

Unit tests are colocated in `tests/` per §92.

## Scene editor sessions

The [browser scene editor](https://danielsimonjr.com/fourJS/editor/) uses `SceneEditorSession` to keep its viewport, outliner and inspector in sync. A session can also run without a DOM or renderer.

```ts
import { SceneEditorSession } from "fourJS/ui/editor";

const scene = new SceneEditorSession({
  name: "Studio",
  items: [{ id: "box", position: [0, 0, 0] }],
});
const subscription = scene.onDidChange(() => {
  console.log(scene.name, scene.selected?.id, scene.canUndo);
});

scene.add({ id: "lamp", position: [1, 2, 3] });
scene.update({ id: "lamp", position: [1, 3, 3] });
scene.undo();
subscription.dispose();
scene.dispose();
```

Use unique, nonblank string IDs. The session copies the project’s item list and shares unchanged items across snapshots. Treat each item and its nested data as immutable. Pass a complete replacement to `update` when editing. The host owns rendering resources and handles file validation and storage.

The first item starts selected. Call `select(id)` or `select(null)` to change or clear the selection without adding an undo step. Adding an item selects it. Removing the selection selects its next neighbor, or the previous one at the end of the list. Undo and redo restore the saved selection along with the project. Both `rename(name)` and `replace(project)` are undoable. The constructor’s second argument limits history to 100 edits by default. Pass zero to disable history.

A project can include immutable `settings`. Call `configure(settings, label)` for an undoable change. Use `replace(project, selectedId, label)` to apply a batch such as grouping or importing objects in one step. Pass `null` to deselect, or omit the ID to select the first item.

Read `history` and `historyIndex` to present revisions, call `goTo(index)` to navigate, and use `clearHistory()` to keep only the current state. To resume a session, validate each stored project and its settings in the host before calling `restoreHistory(snapshots, index)`. The session checks the count against the configured limit, checks item IDs, and resolves each saved selection against its own item list before replacing any state.

## Code Editor and Diff Editor (Monaco-compatible API)

Use `@fourjs/ui/editor` or `fourJS/ui/editor` in the workspace. The published entry points are `@danielsimonjr/fourjs-ui/editor` and `@danielsimonjr/fourjs/ui/editor`. Both provide the same editor classes and factories. Applications that import only the main UI entry point leave out the editor.

Pass an HTML element to mount an editor in the browser, or `null` for a headless editor. Both editors extend `UIWidget`. The [compatibility matrix](../../docs/ui/MONACO_PARITY.md) lists the supported Monaco APIs. When you replace an editor-created model or dispose its editor, the editor releases the model. You own any models you supply explicitly and can share them across views.

```ts
import {
  CompletionItemKind,
  MarkerSeverity,
  Position,
  Range,
  createDiffEditor,
  createEditor,
  createModel,
  defineTheme,
  editor,
  languages,
  setModelMarkers,
} from "@fourjs/ui/editor";

// Create a standalone code editor (pass a DOM container or null for headless/scene mode)
const codeEditor = createEditor(null, {
  value: "function greet(name: string) {\n  return `Hello, ${name}`;\n}\n",
  language: "typescript",
  theme: "vs-dark",
  minimap: { enabled: true },
  wordWrap: "on",
  bracketPairColorization: { enabled: true },
});

const model = codeEditor.getModel()!;
model.pushEditOperations(
  codeEditor.getSelections(),
  [{ range: new Range(2, 11, 2, 16), text: "Hi" }],
  () => null,
);

const contentSub = codeEditor.onDidChangeModelContent((event) => {
  console.log("version", event.versionId, "changes", event.changes.length);
});

// Register language providers using the Monaco-familiar languages API
const completionSub = languages.registerCompletionItemProvider("typescript", {
  provideCompletionItems() {
    return {
      suggestions: [
        {
          label: "console.log",
          kind: CompletionItemKind.Snippet,
          insertText: "console.log(${1:value});$0",
          range: new Range(1, 1, 1, 1),
        },
      ],
    };
  },
});

// Define custom themes and attach diagnostics with squiggles
defineTheme("fourjs-midnight", {
  base: "vs-dark",
  inherit: true,
  rules: [{ token: "keyword", foreground: "C586C0" }],
  colors: { "editor.background": "#10131A" },
});
editor.setTheme("fourjs-midnight");

setModelMarkers(model, "typecheck", [
  {
    severity: MarkerSeverity.Warning,
    message: "Unused parameter",
    startLineNumber: 1,
    startColumn: 16,
    endLineNumber: 1,
    endColumn: 20,
  },
]);

// Side-by-side or inline DiffEditor
const diff = createDiffEditor(null, { renderSideBySide: true });
const original = createModel("const a = 1;\n", "typescript");
const modified = createModel("const a = 2;\n", "typescript");
diff.setModel({ original, modified });
diff.goToDiff("next");

contentSub.dispose();
completionSub.dispose();
diff.dispose();
original.dispose();
modified.dispose();
codeEditor.dispose();
```

### Capabilities overview

- **Text model & piece-tree buffer**: Red-Black `PieceTreeBuffer` / `PieceTreeBuilder` with $O(\log N)$ line/offset mapping and edits on 100k+ line files, `TextModel` (`getValue`, `setValue`, `getLineContent`, `getOffsetAt`, `getPositionAt`, `pushEditOperations`, `applyEdits`, `findMatches`, `detectIndentation`), `ModelRegistry` with URIs, and `UndoRedoStack` with typing coalescing and cursor restoration.
- **Cursors, keybindings, clipboard & IME**: `CursorController` (multi-cursor, rectangular `columnSelect`, grapheme-safe movement, line/text editing commands), `KeyCode`/`KeyMod`/`KeybindingService` (chords and `when` context-key evaluator), `CommandRegistry`, `ActionRegistry`, `CommandPaletteModel`, `ClipboardController` (line-copy and multi-cursor paste), and `IMEController` (atomic composition commit/cancel).
- **Viewport virtualization, rendering & minimap**: `ViewportManager` with $O(1)$ virtualization on 100k+ lines, `WordWrapLayout` (`off`/`on`/`wordWrapColumn`/`bounded`), sticky scroll, `MinimapModel` and overview ruler markers, headless `buildEditorViewSnapshot` (line numbers, gutter, glyph margin, rulers, whitespace, indentation guides), and pooled `EditorDOMRenderer`.
- **Syntax, theming, folding & brackets**: `ThemeService` (`vs`, `vs-dark`, `hc-black`, `hc-light`), `MonarchTokenizer` + incremental `TokenizationController` with 10 built-in grammars (`plaintext`, `javascript`, `typescript`, `json`, `html`, `css`, `markdown`, `python`, `glsl`, `wgsl`), `SemanticTokensController`, `FoldingController` (indent, `#region`, and range providers), `BracketController` (matching & rainbow pair colorization), `AutoClosingController`, and `AutoIndentController` + formatting hooks.
- **Find/replace, decorations, markers, language features & default interactive widgets**: `FindController` (regex, capture groups, preserve-case, whole word, in-selection), `DecorationStore` with `TrackedRangeStickiness`, `MarkerService` with squiggles, `LanguageRegistry` (`languages` facade covering 22 provider families + `SnippetController`), default visible and interactive browser DOM widgets (suggest list + docs pane, hover card with safe zero-`innerHTML` Markdown, signature help with overload switching, find/replace bar, command palette, inline peek panel, right-click/`Shift+F10` `ContextMenuController`, inline `F2` rename, `Ctrl+.` quick-fix menu, content/overlay widgets, view zones) plus `UIWidget`/`WidgetSkin`-ready `editor.widgetSurfaces`, live `CodeEditorDOMBridge`, `EditorAccessibilityController` (ARIA, paged screen-reader mode, live announcements, high-contrast sync), and Myers `computeLineDiff` / `DiffEditor` with interactive split sash and inline deleted zones.

See [`docs/ui/MONACO_PARITY.md`](../../docs/ui/MONACO_PARITY.md) for the full feature parity matrix and [`benchmarks/editor-performance.mjs`](../../benchmarks/editor-performance.mjs) for 100k-line performance benchmarks.

### Attribution

The Red-Black piece-tree data structure in `packages/ui/src/editor/model/piece-tree.ts` is an original clean-room TypeScript implementation for fourJS inspired by the piece-tree text buffer design of Microsoft Visual Studio Code (MIT License).

Workspace name `@fourjs/ui`; publishes as `@danielsimonjr/fourjs-ui`.
