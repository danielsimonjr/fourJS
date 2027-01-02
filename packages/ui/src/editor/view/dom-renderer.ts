/**
 * Duck-typed pooled virtualized DOM renderer for the `@fourjs/ui` code editor
 * subsystem.
 *
 * Original native TypeScript implementation for fourJS. Pooled DOM line reuse
 * and layered editor host structure are inspired by the MIT-licensed Monaco
 * Editor / VS Code view layer architecture.
 */

import type { EditorDisposable } from "../model/uri-events.js";
import { EDITOR_BASE_CSS } from "./editor-styles.js";
import type {
  ControlCharMarker,
  CursorRect,
  EditorViewSnapshot,
  IndentGuide,
  RenderInlineSpan,
  RenderLineModel,
  RenderedRuler,
  SelectionRect,
  StickyScrollLineModel,
  WhitespaceMarker,
} from "./view-snapshot.js";

/** Extra hidden pooled rows retained before shrinking excess DOM nodes. */
const LINE_POOL_SHRINK_SLACK = 8;

/**
 * Duck-typed CSS style bag compatible with browser `CSSStyleDeclaration` and
 * lightweight headless test fakes.
 */
export interface EditorDOMStyleLike {
  /** Optional `CSSStyleDeclaration.setProperty`-compatible custom property setter. */
  readonly setProperty?: (name: string, value: string) => void;
  /** CSS display property. */
  display?: string;
  /** CSS position property. */
  position?: string;
  /** CSS top offset. */
  top?: string;
  /** CSS left offset. */
  left?: string;
  /** CSS width. */
  width?: string;
  /** CSS height. */
  height?: string;
  /** CSS transform. */
  transform?: string;
  /** CSS text color. */
  color?: string;
  /** CSS background color. */
  backgroundColor?: string;
  /** CSS font style. */
  fontStyle?: string;
  /** CSS font weight. */
  fontWeight?: string;
  /** CSS text decoration. */
  textDecoration?: string;
  /** CSS left padding. */
  paddingLeft?: string;
  /** Arbitrary CSS properties or custom variables (`--four-editor-*`). */
  [property: string]:
    string | ((name: string, value: string) => void) | undefined;
}

/**
 * Duck-typed DOM element contract used by {@link EditorDOMRenderer} without
 * depending on DOM lib globals.
 */
export interface EditorDOMElementLike {
  /** Element tag name (e.g. `"DIV"`, `"SPAN"`, `"TEXTAREA"`). */
  readonly tagName: string;
  /** Text content of the element. */
  textContent: string | null;
  /** Space-delimited CSS class list. */
  className: string;
  /** Inline style property bag. */
  readonly style: EditorDOMStyleLike;
  /** Sets an attribute value on the element. */
  setAttribute(name: string, value: string): void;
  /** Reads an attribute value from the element, or `null` when absent. */
  getAttribute(name: string): string | null;
  /** Removes an attribute from the element. */
  removeAttribute(name: string): void;
  /** Appends a child element. */
  appendChild(child: EditorDOMElementLike): unknown;
  /** Removes a direct child element. */
  removeChild(child: EditorDOMElementLike): unknown;
  /** Detaches this element from its parent. */
  remove(): void;
  /** Live child element collection. */
  readonly children: ArrayLike<EditorDOMElementLike>;
  /** Optional DOM event subscription. */
  readonly addEventListener?: (
    type: string,
    listener: (event: unknown) => void,
  ) => void;
  /** Optional DOM event unsubscription. */
  readonly removeEventListener?: (
    type: string,
    listener: (event: unknown) => void,
  ) => void;
  /** Optional text value (for `<textarea>` input host). */
  value?: string;
  /** Optional focus helper. */
  readonly focus?: () => void;
  /** Optional blur helper. */
  readonly blur?: () => void;
  /** Optional layout client width. */
  readonly clientWidth?: number;
  /** Optional layout client height. */
  readonly clientHeight?: number;
  /** Optional vertical scroll position. */
  scrollTop?: number;
  /** Optional horizontal scroll position. */
  scrollLeft?: number;
  /** Optional input type (e.g. `"text"`). */
  type?: string;
  /** Optional input placeholder text. */
  placeholder?: string;
  /** Optional disabled state for buttons/inputs. */
  disabled?: boolean;
  /** Optional bounding client rect measurement for hit-testing. */
  readonly getBoundingClientRect?: () => {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  /** Optional containment parent for pointer target resolution. */
  readonly parentElement?: EditorDOMElementLike | null;
  /** Optional subtree containment check. */
  readonly contains?: (other: unknown) => boolean;
  /** Optional input text selection helper. */
  readonly select?: () => void;
  /** Optional scroll-into-view helper for listbox items. */
  readonly scrollIntoView?: (arg?: unknown) => void;
}

/**
 * Duck-typed DOM document factory required to create editor DOM elements.
 */
export interface EditorDOMDocumentLike {
  /** Creates a new element with the given HTML tag name. */
  createElement(tag: string): EditorDOMElementLike;
}

type PortableEditorHost = EditorDOMElementLike & {
  /** Owning document used when the renderer receives no explicit factory. */
  readonly ownerDocument?: EditorDOMDocumentLike | null;
};

/**
 * A browser HTMLElement or a portable host for an {@link EditorDOMRenderer} mount.
 * Only include the native type when the caller has DOM libraries available.
 */
export type EditorDOMHost = typeof globalThis extends {
  HTMLElement: { prototype: infer Element };
}
  ? Element | PortableEditorHost
  : PortableEditorHost;

/**
 * Configuration options for {@link EditorDOMRenderer}.
 */
export interface EditorDOMRendererOptions {
  /** Document factory used to create elements (defaults to `container.ownerDocument`). */
  readonly document?: EditorDOMDocumentLike;
  /** Inject {@link EDITOR_BASE_CSS} into a scoped `<style>` element. Defaults to `true`. */
  readonly injectStyles?: boolean;
  /** Accessible `aria-label` applied to the hidden input `<textarea>`. Defaults to `"Editor content"`. */
  readonly ariaLabel?: string;
}

interface PooledLineRow {
  readonly lineEl: EditorDOMElementLike;
  readonly overlaysEl: EditorDOMElementLike;
  readonly spansEl: EditorDOMElementLike;
  readonly gutterRowEl: EditorDOMElementLike;
  readonly glyphEl: EditorDOMElementLike;
  readonly lineNumEl: EditorDOMElementLike;
  readonly foldEl: EditorDOMElementLike;
  readonly spanPool: EditorDOMElementLike[];
  readonly guidePool: EditorDOMElementLike[];
  readonly whitespacePool: EditorDOMElementLike[];
  readonly controlCharPool: EditorDOMElementLike[];
  readonly selectionPool: EditorDOMElementLike[];
  readonly cursorPool: EditorDOMElementLike[];
}

function px(value: number): string {
  return `${value}px`;
}

/** Type guard checking whether an opaque node satisfies {@link EditorDOMElementLike}. */
export function isDOMElementLike(
  value: unknown,
): value is EditorDOMElementLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "tagName" in value &&
    "style" in value &&
    typeof (value as { readonly setAttribute?: unknown }).setAttribute ===
      "function" &&
    typeof (value as { readonly remove?: unknown }).remove === "function"
  );
}

function syncElementPool(
  doc: EditorDOMDocumentLike,
  parent: EditorDOMElementLike,
  pool: EditorDOMElementLike[],
  needed: number,
  tag: string,
  dataRole: string,
): void {
  while (pool.length < needed) {
    const el = doc.createElement(tag);
    el.setAttribute("data-four-editor", dataRole);
    parent.appendChild(el);
    pool.push(el);
  }

  const maxRetained =
    needed === 0 ? 0 : needed + Math.min(LINE_POOL_SHRINK_SLACK, needed);
  while (pool.length > maxRetained) {
    const removed = pool.pop()!;
    removed.remove();
  }

  for (let i = needed; i < pool.length; i++) {
    pool[i].style.display = "none";
  }
}

/**
 * Pooled virtualized DOM host renderer for `@fourjs/ui` code editors.
 *
 * Mounts layered gutter, content, line, ruler, sticky-scroll, minimap,
 * overview-ruler, and accessible `<textarea>` input surfaces onto any
 * duck-typed {@link EditorDOMHost} and updates visible lines in place via
 * pooled DOM rows so scrolling 100k+ line files avoids per-frame DOM churn.
 */
export class EditorDOMRenderer implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #styleEl: EditorDOMElementLike | null;
  readonly #rootEl: EditorDOMElementLike;
  readonly #gutterLayer: EditorDOMElementLike;
  readonly #contentLayer: EditorDOMElementLike;
  readonly #rulersLayer: EditorDOMElementLike;
  readonly #linesLayer: EditorDOMElementLike;
  readonly #viewZonesLayer: EditorDOMElementLike;
  readonly #stickyLayer: EditorDOMElementLike;
  readonly #minimapLayer: EditorDOMElementLike;
  readonly #minimapSliderEl: EditorDOMElementLike;
  readonly #minimapStripsLayer: EditorDOMElementLike;
  readonly #overviewLayer: EditorDOMElementLike;
  readonly #vScrollbarLayer: EditorDOMElementLike;
  readonly #vScrollbarThumbEl: EditorDOMElementLike;
  readonly #hScrollbarLayer: EditorDOMElementLike;
  readonly #hScrollbarThumbEl: EditorDOMElementLike;
  readonly #lightbulbEl: EditorDOMElementLike;
  readonly #contentWidgetsLayer: EditorDOMElementLike;
  readonly #overlayWidgetsLayer: EditorDOMElementLike;
  readonly #widgetsLayer: EditorDOMElementLike;
  readonly #inputEl: EditorDOMElementLike;

  readonly #linePool: PooledLineRow[] = [];
  readonly #rulerPool: EditorDOMElementLike[] = [];
  readonly #stickyPool: EditorDOMElementLike[] = [];
  readonly #minimapStripPool: EditorDOMElementLike[] = [];
  readonly #overviewMarkerPool: EditorDOMElementLike[] = [];
  readonly #viewZoneHostMap = new Map<string, EditorDOMElementLike>();

  #disposed = false;

  /**
   * Mounts the virtualized editor DOM layers inside `container`.
   */
  constructor(
    container: EditorDOMHost,
    options: EditorDOMRendererOptions = {},
  ) {
    const doc = options.document ?? container.ownerDocument ?? null;
    if (!doc) {
      throw new Error(
        "EditorDOMRenderer requires a document via options.document or container.ownerDocument",
      );
    }
    this.#doc = doc;

    if (options.injectStyles ?? true) {
      const styleEl = doc.createElement("style");
      styleEl.setAttribute("data-four-editor", "styles");
      styleEl.textContent = EDITOR_BASE_CSS;
      container.appendChild(styleEl);
      this.#styleEl = styleEl;
    } else {
      this.#styleEl = null;
    }

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor", "root");
    rootEl.setAttribute("role", "presentation");
    rootEl.className = "four-editor-root";
    this.#rootEl = rootEl;

    this.#gutterLayer = this.#createLayer("gutter", "four-editor-gutter");
    this.#contentLayer = this.#createLayer("content", "four-editor-content");
    this.#rulersLayer = this.#createLayer("rulers", "four-editor-rulers");
    this.#linesLayer = this.#createLayer("lines", "four-editor-lines");
    this.#viewZonesLayer = this.#createLayer(
      "view-zones",
      "four-editor-view-zones",
    );
    this.#stickyLayer = this.#createLayer("sticky", "four-editor-sticky");
    this.#stickyLayer.style.display = "none";

    this.#contentLayer.appendChild(this.#rulersLayer);
    this.#contentLayer.appendChild(this.#linesLayer);
    this.#contentLayer.appendChild(this.#viewZonesLayer);
    this.#contentLayer.appendChild(this.#stickyLayer);

    this.#minimapLayer = this.#createLayer("minimap", "four-editor-minimap");
    this.#minimapLayer.style.display = "none";
    this.#minimapSliderEl = this.#createLayer(
      "minimap-slider",
      "four-editor-minimap-slider",
    );
    this.#minimapStripsLayer = this.#createLayer(
      "minimap-strips",
      "four-editor-minimap-strips",
    );
    this.#minimapLayer.appendChild(this.#minimapStripsLayer);
    this.#minimapLayer.appendChild(this.#minimapSliderEl);

    this.#overviewLayer = this.#createLayer("overview", "four-editor-overview");
    this.#overviewLayer.style.display = "none";

    this.#vScrollbarLayer = this.#createLayer(
      "v-scrollbar",
      "four-editor-v-scrollbar",
    );
    this.#vScrollbarLayer.style.display = "none";
    this.#vScrollbarThumbEl = this.#createLayer(
      "v-scrollbar-thumb",
      "four-editor-v-scrollbar-thumb",
    );
    this.#vScrollbarLayer.appendChild(this.#vScrollbarThumbEl);

    this.#hScrollbarLayer = this.#createLayer(
      "h-scrollbar",
      "four-editor-h-scrollbar",
    );
    this.#hScrollbarLayer.style.display = "none";
    this.#hScrollbarThumbEl = this.#createLayer(
      "h-scrollbar-thumb",
      "four-editor-h-scrollbar-thumb",
    );
    this.#hScrollbarLayer.appendChild(this.#hScrollbarThumbEl);

    const lightbulbEl = doc.createElement("span");
    lightbulbEl.setAttribute("data-four-editor", "lightbulb");
    lightbulbEl.setAttribute("role", "button");
    lightbulbEl.setAttribute("aria-label", "Show Code Actions");
    lightbulbEl.className = "four-editor-lightbulb";
    lightbulbEl.textContent = "💡";
    lightbulbEl.style.display = "none";
    this.#lightbulbEl = lightbulbEl;

    const inputEl = doc.createElement("textarea");
    inputEl.setAttribute("data-four-editor", "input");
    inputEl.className = "four-editor-input";
    inputEl.setAttribute("aria-label", options.ariaLabel ?? "Editor content");
    inputEl.setAttribute("aria-multiline", "true");
    inputEl.setAttribute("aria-roledescription", "editor");
    inputEl.setAttribute("autocomplete", "off");
    inputEl.setAttribute("autocorrect", "off");
    inputEl.setAttribute("autocapitalize", "off");
    inputEl.setAttribute("spellcheck", "false");
    inputEl.setAttribute("wrap", "off");
    inputEl.setAttribute("tabindex", "0");
    this.#inputEl = inputEl;

    this.#contentWidgetsLayer = this.#createLayer(
      "content-widgets",
      "four-editor-content-widgets",
    );
    this.#overlayWidgetsLayer = this.#createLayer(
      "overlay-widgets",
      "four-editor-overlay-widgets",
    );
    this.#widgetsLayer = this.#createLayer("widgets", "four-editor-widgets");

    rootEl.appendChild(this.#gutterLayer);
    rootEl.appendChild(this.#contentLayer);
    rootEl.appendChild(this.#minimapLayer);
    rootEl.appendChild(this.#overviewLayer);
    rootEl.appendChild(this.#vScrollbarLayer);
    rootEl.appendChild(this.#hScrollbarLayer);
    rootEl.appendChild(this.#lightbulbEl);
    rootEl.appendChild(this.#contentWidgetsLayer);
    rootEl.appendChild(this.#overlayWidgetsLayer);
    rootEl.appendChild(this.#widgetsLayer);
    rootEl.appendChild(this.#inputEl);

    container.appendChild(rootEl);
  }

  /**
   * Applies CSS custom properties (for example `--four-editor-bg`) to the
   * mounted editor root element. No-op after {@link dispose}.
   */
  applyThemeVariables(vars: Readonly<Record<string, string>>): void {
    if (this.#disposed) return;
    const style = this.#rootEl.style;
    for (const [key, value] of Object.entries(vars)) {
      const prop = key.startsWith("--") ? key : `--${key}`;
      if (style.setProperty) {
        style.setProperty(prop, value);
      } else {
        style[prop] = value;
      }
    }
  }

  /**
   * Reconciles all DOM layers against `snapshot`, updating pooled line rows
   * in place and shrinking excess nodes when the visible slice contracts.
   * No-op after {@link dispose}.
   */
  render(snapshot: EditorViewSnapshot): void {
    if (this.#disposed) return;

    const { layout } = snapshot;
    this.#rootEl.style.width = px(layout.width);
    this.#rootEl.style.height = px(layout.height);

    const gutterWidth =
      layout.glyphMarginWidth +
      layout.lineNumbersWidth +
      layout.decorationsWidth;
    this.#gutterLayer.style.left = px(layout.glyphMarginLeft);
    this.#gutterLayer.style.width = px(gutterWidth);
    this.#gutterLayer.style.height = px(layout.height);
    this.#lightbulbEl.style.left = px(layout.glyphMarginLeft + 2);

    this.#contentLayer.style.left = px(layout.contentLeft);
    this.#contentLayer.style.width = px(layout.contentWidth);
    this.#contentLayer.style.height = px(layout.height);

    const scrollTranslate = `translateX(${-snapshot.scrollLeft}px)`;
    this.#linesLayer.style.width = px(snapshot.scrollWidth);
    this.#linesLayer.style.transform = scrollTranslate;
    this.#rulersLayer.style.transform = scrollTranslate;

    this.#renderLines(snapshot.lines);
    this.#renderRulers(snapshot.rulers);
    this.#renderStickyLines(snapshot.stickyLines);
    this.#renderMinimap(snapshot);
    this.#renderOverviewMarkers(snapshot);
    this.#renderScrollbars(snapshot);
  }

  /** Positions or hides the inline quick-fix lightbulb glyph in the gutter. */
  renderLightbulb(topPx: number | null, heightPx?: number): void {
    if (this.#disposed) return;
    if (topPx === null) {
      this.#lightbulbEl.style.display = "none";
      return;
    }
    this.#lightbulbEl.style.display = "";
    this.#lightbulbEl.style.top = px(topPx);
    if (heightPx !== undefined) {
      this.#lightbulbEl.style.height = px(heightPx);
    }
  }

  /** Clears model-specific content while preserving the mounted editor and input. */
  clearModel(): void {
    if (this.#disposed) return;
    this.#renderLines([]);
    this.#renderStickyLines([]);
    this.#renderRulers([]);
    this.renderViewZones([]);
    this.#minimapLayer.style.display = "none";
    this.#overviewLayer.style.display = "none";
    this.#vScrollbarLayer.style.display = "none";
    this.#hScrollbarLayer.style.display = "none";
    this.#lightbulbEl.style.display = "none";
    this.#inputEl.value = "";
  }

  /**
   * Returns the root `[data-four-editor="root"]` element.
   */
  getRootElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /**
   * Returns the document factory bound to this DOM renderer.
   */
  getDocument(): EditorDOMDocumentLike {
    return this.#doc;
  }

  /**
   * Returns the interactive widgets overlay container element.
   */
  getWidgetsLayer(): EditorDOMElementLike {
    return this.#widgetsLayer;
  }

  /**
   * Returns the content-widgets container element.
   */
  getContentWidgetsLayer(): EditorDOMElementLike {
    return this.#contentWidgetsLayer;
  }

  /**
   * Returns the overlay-widgets container element.
   */
  getOverlayWidgetsLayer(): EditorDOMElementLike {
    return this.#overlayWidgetsLayer;
  }

  /**
   * Returns the scrollable content container element.
   */
  getContentLayer(): EditorDOMElementLike {
    return this.#contentLayer;
  }

  /** Returns the minimap container element. */
  getMinimapLayer(): EditorDOMElementLike {
    return this.#minimapLayer;
  }

  /** Returns the minimap slider element. */
  getMinimapSliderElement(): EditorDOMElementLike {
    return this.#minimapSliderEl;
  }

  /** Returns the vertical custom scrollbar track element. */
  getVerticalScrollbarLayer(): EditorDOMElementLike {
    return this.#vScrollbarLayer;
  }

  /** Returns the vertical custom scrollbar thumb element. */
  getVerticalScrollbarThumbElement(): EditorDOMElementLike {
    return this.#vScrollbarThumbEl;
  }

  /** Returns the horizontal custom scrollbar track element. */
  getHorizontalScrollbarLayer(): EditorDOMElementLike {
    return this.#hScrollbarLayer;
  }

  /** Returns the horizontal custom scrollbar thumb element. */
  getHorizontalScrollbarThumbElement(): EditorDOMElementLike {
    return this.#hScrollbarThumbEl;
  }

  /** Returns the inline quick-fix lightbulb glyph element. */
  getLightbulbElement(): EditorDOMElementLike {
    return this.#lightbulbEl;
  }

  /**
   * Synchronizes mounted inline view-zone DOM elements against `zones`.
   */
  renderViewZones(
    zones: readonly {
      readonly id: string;
      readonly topPx: number;
      readonly heightPx: number;
      readonly domNode: unknown;
    }[],
  ): void {
    if (this.#disposed) return;
    const activeIds = new Set<string>();
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      activeIds.add(z.id);
      let host = this.#viewZoneHostMap.get(z.id);
      if (!host) {
        host = this.#createLayer("view-zone", "four-editor-view-zone");
        host.setAttribute("data-zone-id", z.id);
        this.#viewZonesLayer.appendChild(host);
        this.#viewZoneHostMap.set(z.id, host);
      }
      host.style.top = px(z.topPx);
      host.style.height = px(z.heightPx);
      host.style.display = z.heightPx > 0 ? "" : "none";

      if (isDOMElementLike(z.domNode)) {
        if (host.children.length === 0 || host.children[0] !== z.domNode) {
          while (host.children.length > 0) {
            host.children[host.children.length - 1].remove();
          }
          host.appendChild(z.domNode);
        }
      }
    }

    for (const [id, host] of this.#viewZoneHostMap) {
      if (!activeIds.has(id)) {
        host.remove();
        this.#viewZoneHostMap.delete(id);
      }
    }
  }

  /**
   * Returns the hidden accessible `<textarea data-four-editor="input">` element.
   */
  getInputElement(): EditorDOMElementLike {
    return this.#inputEl;
  }

  /**
   * Returns the number of currently retained pooled line rows.
   */
  getPooledLineCount(): number {
    return this.#linePool.length;
  }

  /**
   * Detaches the mounted root element and any injected stylesheet from the
   * host container and releases pooled row references. Idempotent.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#rootEl.remove();
    if (this.#styleEl !== null) {
      this.#styleEl.remove();
    }

    this.#linePool.length = 0;
    this.#rulerPool.length = 0;
    this.#stickyPool.length = 0;
    this.#minimapStripPool.length = 0;
    this.#overviewMarkerPool.length = 0;
    this.#viewZoneHostMap.clear();
  }

  #createLayer(dataRole: string, className: string): EditorDOMElementLike {
    const el = this.#doc.createElement("div");
    el.setAttribute("data-four-editor", dataRole);
    el.className = className;
    return el;
  }

  #createPooledLineRow(): PooledLineRow {
    const lineEl = this.#createLayer("line", "four-editor-line");
    const overlaysEl = this.#createLayer(
      "line-overlays",
      "four-editor-line-overlays",
    );
    const spansEl = this.#createLayer("line-spans", "four-editor-line-spans");
    lineEl.appendChild(overlaysEl);
    lineEl.appendChild(spansEl);
    this.#linesLayer.appendChild(lineEl);

    const gutterRowEl = this.#createLayer(
      "gutter-line",
      "four-editor-gutter-line",
    );
    const glyphEl = this.#doc.createElement("span");
    glyphEl.setAttribute("data-four-editor", "glyph");
    glyphEl.className = "four-editor-glyph";
    const lineNumEl = this.#doc.createElement("span");
    lineNumEl.setAttribute("data-four-editor", "line-number");
    lineNumEl.className = "four-editor-line-number";
    const foldEl = this.#doc.createElement("span");
    foldEl.setAttribute("data-four-editor", "fold");
    foldEl.className = "four-editor-fold";

    gutterRowEl.appendChild(glyphEl);
    gutterRowEl.appendChild(lineNumEl);
    gutterRowEl.appendChild(foldEl);
    this.#gutterLayer.appendChild(gutterRowEl);

    return {
      lineEl,
      overlaysEl,
      spansEl,
      gutterRowEl,
      glyphEl,
      lineNumEl,
      foldEl,
      spanPool: [],
      guidePool: [],
      whitespacePool: [],
      controlCharPool: [],
      selectionPool: [],
      cursorPool: [],
    };
  }

  #renderLines(lines: readonly RenderLineModel[]): void {
    const needed = lines.length;
    while (this.#linePool.length < needed) {
      this.#linePool.push(this.#createPooledLineRow());
    }

    const maxRetained =
      needed === 0 ? 0 : needed + Math.min(LINE_POOL_SHRINK_SLACK, needed);
    while (this.#linePool.length > maxRetained) {
      const removed = this.#linePool.pop()!;
      removed.lineEl.remove();
      removed.gutterRowEl.remove();
    }

    for (let i = 0; i < needed; i++) {
      this.#updatePooledLineRow(this.#linePool[i], lines[i]);
    }

    for (let i = needed; i < this.#linePool.length; i++) {
      const unused = this.#linePool[i];
      unused.lineEl.style.display = "none";
      unused.gutterRowEl.style.display = "none";
    }
  }

  #updatePooledLineRow(row: PooledLineRow, line: RenderLineModel): void {
    const topStr = px(line.topPx);
    const heightStr = px(line.heightPx);

    row.lineEl.style.display = "";
    row.lineEl.style.top = topStr;
    row.lineEl.style.height = heightStr;
    row.lineEl.style.paddingLeft = line.indentPx > 0 ? px(line.indentPx) : "";
    row.lineEl.setAttribute("data-view-line", String(line.viewLineNumber));
    row.lineEl.setAttribute("data-model-line", String(line.modelLineNumber));

    const lineClasses = ["four-editor-line"];
    if (line.highlightLine) {
      lineClasses.push("four-editor-line-active");
    }
    for (const cls of line.wholeLineClasses) {
      lineClasses.push(cls);
    }
    row.lineEl.className = lineClasses.join(" ");

    row.gutterRowEl.style.display = "";
    row.gutterRowEl.style.top = topStr;
    row.gutterRowEl.style.height = heightStr;
    const gutterClasses = ["four-editor-gutter-line"];
    if (line.highlightGutter) {
      gutterClasses.push("four-editor-gutter-active");
    }
    for (const cls of line.gutter.marginClasses) {
      gutterClasses.push(cls);
    }
    row.gutterRowEl.className = gutterClasses.join(" ");

    row.glyphEl.className =
      line.gutter.glyphClasses.length > 0
        ? `four-editor-glyph ${line.gutter.glyphClasses.join(" ")}`
        : "four-editor-glyph";
    row.lineNumEl.textContent = line.gutter.lineNumberText;

    const foldClasses = ["four-editor-fold"];
    for (const cls of line.gutter.lineDecorationClasses) {
      foldClasses.push(cls);
    }
    row.foldEl.className = foldClasses.join(" ");
    row.foldEl.setAttribute("data-fold-state", line.gutter.foldState);
    row.foldEl.setAttribute("data-model-line", String(line.modelLineNumber));
    if (line.gutter.foldState === "collapsed") {
      row.foldEl.setAttribute("role", "button");
      row.foldEl.setAttribute("aria-label", "Expand region");
      row.foldEl.textContent = "▸";
    } else if (line.gutter.foldState === "expanded") {
      row.foldEl.setAttribute("role", "button");
      row.foldEl.setAttribute("aria-label", "Collapse region");
      row.foldEl.textContent = "▾";
    } else {
      row.foldEl.removeAttribute("role");
      row.foldEl.removeAttribute("aria-label");
      row.foldEl.textContent = "";
    }

    this.#renderRowSpans(row, line.spans);
    this.#renderRowGuides(row, line.indentGuides);
    this.#renderRowWhitespace(row, line.whitespace);
    this.#renderRowControlChars(row, line.controlChars);
    this.#renderRowSelections(row, line.selectionRects);
    this.#renderRowCursors(row, line.cursorRects);
  }

  #renderRowSpans(
    row: PooledLineRow,
    spans: readonly RenderInlineSpan[],
  ): void {
    syncElementPool(
      this.#doc,
      row.spansEl,
      row.spanPool,
      spans.length,
      "span",
      "span",
    );
    for (let i = 0; i < spans.length; i++) {
      const spanModel = spans[i];
      const el = row.spanPool[i];
      el.style.display = "";
      el.textContent = spanModel.text;
      el.className = spanModel.classNames.join(" ");
      el.style.color = spanModel.foreground ?? "";
      el.style.backgroundColor = spanModel.background ?? "";
      el.style.fontStyle = spanModel.fontStyle ?? "";
      if (spanModel.isInjected) {
        el.setAttribute("data-injected", "true");
      } else {
        el.removeAttribute("data-injected");
      }
    }
  }

  #renderRowGuides(row: PooledLineRow, guides: readonly IndentGuide[]): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.guidePool,
      guides.length,
      "div",
      "indent-guide",
    );
    for (let i = 0; i < guides.length; i++) {
      const guide = guides[i];
      const el = row.guidePool[i];
      el.style.display = "";
      el.style.left = px(guide.leftPx);
      el.className = guide.isActive
        ? "four-editor-indent-guide four-editor-indent-guide-active"
        : "four-editor-indent-guide";
    }
  }

  #renderRowWhitespace(
    row: PooledLineRow,
    markers: readonly WhitespaceMarker[],
  ): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.whitespacePool,
      markers.length,
      "span",
      "whitespace",
    );
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const el = row.whitespacePool[i];
      el.style.display = "";
      el.style.left = px(marker.leftPx);
      el.style.width = px(marker.widthPx);
      el.setAttribute("data-ws-kind", marker.kind);
      el.textContent = marker.kind === "tab" ? "→" : "·";
    }
  }

  #renderRowControlChars(
    row: PooledLineRow,
    markers: readonly ControlCharMarker[],
  ): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.controlCharPool,
      markers.length,
      "span",
      "control-char",
    );
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const el = row.controlCharPool[i];
      el.style.display = "";
      el.style.left = px(marker.leftPx);
      el.textContent = `\\x${marker.codePoint.toString(16).padStart(2, "0")}`;
    }
  }

  #renderRowSelections(
    row: PooledLineRow,
    rects: readonly SelectionRect[],
  ): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.selectionPool,
      rects.length,
      "div",
      "selection",
    );
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      const el = row.selectionPool[i];
      el.style.display = "";
      el.style.left = px(rect.leftPx);
      el.style.width = px(rect.widthPx);
      el.className = rect.isPrimary
        ? "four-editor-selection"
        : "four-editor-selection four-editor-selection-secondary";
    }
  }

  #renderRowCursors(row: PooledLineRow, rects: readonly CursorRect[]): void {
    syncElementPool(
      this.#doc,
      row.overlaysEl,
      row.cursorPool,
      rects.length,
      "div",
      "cursor",
    );
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      const el = row.cursorPool[i];
      el.style.display = "";
      el.style.left = px(rect.leftPx);
      el.style.width = px(rect.widthPx);
      el.style.height = px(rect.heightPx);
      el.setAttribute("data-cursor-style", rect.style);
      el.className = rect.isPrimary
        ? "four-editor-cursor"
        : "four-editor-cursor four-editor-cursor-secondary";
    }
  }

  #renderRulers(rulers: readonly RenderedRuler[]): void {
    syncElementPool(
      this.#doc,
      this.#rulersLayer,
      this.#rulerPool,
      rulers.length,
      "div",
      "ruler",
    );
    for (let i = 0; i < rulers.length; i++) {
      const ruler = rulers[i];
      const el = this.#rulerPool[i];
      el.style.display = "";
      el.style.left = px(ruler.leftPx);
      el.style.backgroundColor = ruler.color ?? "";
      el.setAttribute("data-ruler-column", String(ruler.column));
    }
  }

  #renderStickyLines(stickyLines: readonly StickyScrollLineModel[]): void {
    if (stickyLines.length === 0) {
      this.#stickyLayer.style.display = "none";
      syncElementPool(
        this.#doc,
        this.#stickyLayer,
        this.#stickyPool,
        0,
        "div",
        "sticky-line",
      );
      return;
    }

    this.#stickyLayer.style.display = "";
    syncElementPool(
      this.#doc,
      this.#stickyLayer,
      this.#stickyPool,
      stickyLines.length,
      "div",
      "sticky-line",
    );
    for (let i = 0; i < stickyLines.length; i++) {
      const sticky = stickyLines[i];
      const el = this.#stickyPool[i];
      el.style.display = "";
      el.style.top = px(sticky.topPx);
      el.setAttribute("data-model-line", String(sticky.modelLineNumber));
      el.setAttribute("data-line-number", sticky.lineNumberText);
      el.setAttribute("role", "button");
      el.textContent = sticky.text;
    }
  }

  #renderMinimap(snapshot: EditorViewSnapshot): void {
    const slider = snapshot.minimapSlider;
    if (!slider.visible || snapshot.layout.minimapWidth <= 0) {
      this.#minimapLayer.style.display = "none";
      syncElementPool(
        this.#doc,
        this.#minimapStripsLayer,
        this.#minimapStripPool,
        0,
        "div",
        "minimap-strip",
      );
      return;
    }

    this.#minimapLayer.style.display = "";
    this.#minimapLayer.style.left = px(snapshot.layout.minimapLeft);
    this.#minimapLayer.style.width = px(snapshot.layout.minimapWidth);
    this.#minimapLayer.style.height = px(slider.minimapHeight);

    this.#minimapSliderEl.style.top = px(slider.sliderTop);
    this.#minimapSliderEl.style.height = px(slider.sliderHeight);

    const strips = snapshot.minimapStrips;
    syncElementPool(
      this.#doc,
      this.#minimapStripsLayer,
      this.#minimapStripPool,
      strips.length,
      "div",
      "minimap-strip",
    );
    for (let i = 0; i < strips.length; i++) {
      const strip = strips[i];
      const el = this.#minimapStripPool[i];
      el.style.display = "";
      el.style.top = px(strip.y);
      el.style.height = px(slider.lineHeightPx);
      el.setAttribute("data-line-number", String(strip.lineNumber));
      el.setAttribute("data-run-count", String(strip.runs.length));
      el.style.backgroundColor = strip.decorationColors[0] ?? "";
    }
  }

  #renderOverviewMarkers(snapshot: EditorViewSnapshot): void {
    const markers = snapshot.overviewMarkers;
    if (snapshot.layout.overviewRulerWidth <= 0 || markers.length === 0) {
      this.#overviewLayer.style.display = "none";
      syncElementPool(
        this.#doc,
        this.#overviewLayer,
        this.#overviewMarkerPool,
        0,
        "div",
        "overview-marker",
      );
      return;
    }

    this.#overviewLayer.style.display = "";
    this.#overviewLayer.style.left = px(snapshot.layout.overviewRulerLeft);
    this.#overviewLayer.style.width = px(snapshot.layout.overviewRulerWidth);
    this.#overviewLayer.style.height = px(snapshot.layout.height);

    syncElementPool(
      this.#doc,
      this.#overviewLayer,
      this.#overviewMarkerPool,
      markers.length,
      "div",
      "overview-marker",
    );
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const el = this.#overviewMarkerPool[i];
      el.style.display = "";
      el.style.top = px(marker.y);
      el.style.height = px(marker.height);
      el.style.backgroundColor = marker.color;
      el.setAttribute("data-lane", String(marker.lane));
    }
  }

  #renderScrollbars(snapshot: EditorViewSnapshot): void {
    const { layout, scrollTop, scrollLeft, scrollHeight, scrollWidth } =
      snapshot;
    const minThumb = 20;

    const maxScrollTop = Math.max(0, scrollHeight - layout.height);
    if (maxScrollTop > 0 && layout.height > 0) {
      const thumbH = Math.min(
        layout.height,
        Math.max(minThumb, (layout.height * layout.height) / scrollHeight),
      );
      const maxThumbTop = Math.max(0, layout.height - thumbH);
      const thumbTop = (scrollTop / maxScrollTop) * maxThumbTop;
      this.#vScrollbarLayer.style.display = "";
      this.#vScrollbarLayer.style.height = px(layout.height);
      this.#vScrollbarThumbEl.style.top = px(thumbTop);
      this.#vScrollbarThumbEl.style.height = px(thumbH);
    } else {
      this.#vScrollbarLayer.style.display = "none";
    }

    const maxScrollLeft = Math.max(0, scrollWidth - layout.contentWidth);
    if (maxScrollLeft > 0 && layout.contentWidth > 0) {
      const thumbW = Math.min(
        layout.contentWidth,
        Math.max(
          minThumb,
          (layout.contentWidth * layout.contentWidth) / scrollWidth,
        ),
      );
      const maxThumbLeft = Math.max(0, layout.contentWidth - thumbW);
      const thumbLeft = (scrollLeft / maxScrollLeft) * maxThumbLeft;
      this.#hScrollbarLayer.style.display = "";
      this.#hScrollbarLayer.style.left = px(layout.contentLeft);
      this.#hScrollbarLayer.style.width = px(layout.contentWidth);
      this.#hScrollbarThumbEl.style.left = px(thumbLeft);
      this.#hScrollbarThumbEl.style.width = px(thumbW);
    } else {
      this.#hScrollbarLayer.style.display = "none";
    }
  }
}
