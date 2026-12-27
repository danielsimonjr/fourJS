# @fourjs/ui

Retained-mode UI at §113a's MVP tier. Part of [fourJS](../../README.md).

Implements the MVP tier of §73–75 in [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 11. Widgets are scene nodes; **widgets do not draw themselves** — the dependency matrix gives this package `core`, `math`, `scene`, `input`, and `text` (no `render`, `materials`, or `geometry`), so a widget owns hierarchy, size, hit area, and state, and the application supplies the pixels through the `WidgetSkin` seam.

## Reactive DOM with VanJS

Use `fourJS/ui/van` or `@fourjs/ui/van` in a browser for the
[VanJS 1.6.2](https://github.com/vanjs-org/van/tree/842b68d5667b5f6e5354773fcb47fe775e56f540)
core API. Both routes expose the same default export, also named `van`.
They create real DOM elements. The existing `fourJS/ui` widgets stay in
the scene tree, and importing that entry never installs a DOM renderer.

```ts
import van from "fourJS/ui/van";

const count = van.state(0);
const label = van.derive(() => `Count: ${count.val}`);
const { button, output, section } = van.tags;
const controls = section(
  button({ onclick: () => ++count.val }, "Add one"),
  output(label),
);
van.add(document.body, controls);
```

Read `val` to track a dependency and `rawVal` for an untracked read.
Observed writes batch in a microtask. Derived states update before DOM
bindings, then `oldVal` catches up. An unobserved state updates its old
value immediately. Keep a binding connected while it is in use. VanJS
prunes subscriptions to detached nodes.

Use `van.tags("http://www.w3.org/2000/svg")` for SVG. Props can contain
values, states and derived functions. For a replaceable event handler,
pass a state containing the function. Children can be nested arrays,
nodes, primitives, states or binding functions. Strings become text.
Only supply application-controlled tag names, props, event handlers and
URLs. This API does not sanitize HTML or URL-valued properties.

To attach behavior to an existing element, keep its identity by returning
it from the hydration callback. Returning another node replaces it.
Returning `null` removes it.

```ts
const existing = document.querySelector("h1");
if (existing) {
  van.hydrate(existing, (heading) => {
    heading.textContent = label.val;
    return heading;
  });
}
```

The debug entries `fourJS/ui/van/debug` and `@fourjs/ui/van/debug` validate
state values, children, bindings and properties. Use `startCapturingErrors()`
to collect diagnostics in `capturedErrors`, then `stopCapturingErrors()` to
restore throwing. Include the DOM library when type-checking browser code.
Core and debug share the same runtime. The separate VanX and VanUI
packages are outside the core API.

### Compatibility checks

The [MIT-licensed runtime](van/upstream/LICENSE) and declarations in
`van/upstream` come from the pinned revision above. The only local source
change is a documentation comment on the debug getter. The
[Chromium suite](../../tests/browser/van.spec.ts) runs the matching upstream
tests offline against the built entry points, including the delayed cleanup
cases. After building, run `bun run test:browser tests/browser/van.spec.ts --project=chromium`
with Chromium installed and `bun run publish-names:test` for the isolated
consumer and source identity checks.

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

Workspace name `@fourjs/ui`; publishes as `@danielsimonjr/fourjs-ui`.
