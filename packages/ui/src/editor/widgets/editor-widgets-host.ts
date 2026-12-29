/**
 * Unified interactive widget host coordinating:
 * 1. FourJS scene-graph {@link EditorPopupSurfaceWidget} (`UIWidget` +
 *    `WidgetSkin` + `AccessibilityMirror` surfaces for headless/GPU scenes).
 * 2. Default visible, interactive browser DOM views (suggest list, hover card,
 *    signature help, find/replace bar, command palette, peek panel, context
 *    menu, inline rename input, and code-action quick-fix menu) plus external
 *    content/overlay widgets and inline view zones.
 */

import type { Vector2 } from "@fourjs/math";

import { UIWidget } from "../../widget.js";
import type { FindStateSnapshot } from "../interaction/find-helpers.js";
import type { ModelRegistry } from "../model/model-registry.js";
import type { Position } from "../model/primitives.js";
import type { EditorDisposable } from "../model/uri-events.js";
import {
  isDOMElementLike,
  type EditorDOMElementLike,
  type EditorDOMRenderer,
} from "../view/dom-renderer.js";
import type { ViewportManager } from "../view/viewport.js";
import type { CodeActionWidgetState } from "./code-features-controllers.js";
import type { ContextMenuWidgetState } from "./context-menu.js";
import {
  CommandPaletteDOMView,
  FindReplaceDOMView,
  type CommandPaletteDOMCallbacks,
  type FindReplaceDOMCallbacks,
} from "./dom-find-palette.js";
import {
  CodeActionMenuDOMView,
  ContextMenuDOMView,
  PeekPanelDOMView,
  RenameInputDOMView,
  type CodeActionMenuDOMCallbacks,
  type ContextMenuDOMCallbacks,
  type PeekPanelDOMCallbacks,
  type RenameInputDOMCallbacks,
} from "./dom-peek-context.js";
import {
  HoverDOMView,
  SignatureHelpDOMView,
  SuggestDOMView,
  type PopupAnchorCoords,
  type SignatureHelpDOMCallbacks,
  type SuggestDOMCallbacks,
} from "./dom-suggest-hover.js";
import type {
  HoverWidgetState,
  SignatureHelpWidgetState,
  SuggestWidgetState,
} from "./intellisense-controllers.js";
import type {
  CommandPaletteWidgetState,
  PeekWidgetState,
  RenameWidgetState,
} from "./navigation-controllers.js";
import {
  ContentWidgetPositionPreference,
  OverlayWidgetPositionPreference,
  type ContentWidgetManager,
  type OverlayWidgetManager,
  type ViewZoneManager,
} from "./widget-managers.js";

/** Identifies each built-in interactive editor popup/overlay surface. */
export type EditorPopupSurfaceKind =
  | "suggest"
  | "hover"
  | "signature-help"
  | "find"
  | "command-palette"
  | "peek"
  | "context-menu"
  | "rename"
  | "code-actions";

const SURFACE_META: Readonly<
  Record<
    EditorPopupSurfaceKind,
    {
      readonly role: string;
      readonly label: string;
      readonly defaultWidth: number;
      readonly defaultHeight: number;
    }
  >
> = {
  suggest: {
    role: "listbox",
    label: "Suggestions",
    defaultWidth: 280,
    defaultHeight: 200,
  },
  hover: {
    role: "tooltip",
    label: "Hover information",
    defaultWidth: 320,
    defaultHeight: 96,
  },
  "signature-help": {
    role: "region",
    label: "Parameter hints",
    defaultWidth: 340,
    defaultHeight: 80,
  },
  find: {
    role: "dialog",
    label: "Find and Replace",
    defaultWidth: 340,
    defaultHeight: 68,
  },
  "command-palette": {
    role: "dialog",
    label: "Command Palette",
    defaultWidth: 440,
    defaultHeight: 240,
  },
  peek: {
    role: "region",
    label: "Peek view",
    defaultWidth: 600,
    defaultHeight: 200,
  },
  "context-menu": {
    role: "menu",
    label: "Editor context menu",
    defaultWidth: 210,
    defaultHeight: 220,
  },
  rename: {
    role: "dialog",
    label: "Rename symbol",
    defaultWidth: 200,
    defaultHeight: 36,
  },
  "code-actions": {
    role: "menu",
    label: "Code actions",
    defaultWidth: 220,
    defaultHeight: 120,
  },
};

/**
 * Retained-mode fourJS {@link UIWidget} representing a single interactive
 * editor popup/overlay surface.
 *
 * Applications hosting {@link CodeEditor} inside a fourJS WebGPU/WebGL/Canvas/
 * SVG scene can attach a {@link WidgetSkin} to any surface in
 * `editor.widgetSurfaces` to draw suggest lists, hover cards, find bars,
 * command palettes, peek panels, and context menus natively in the scene graph.
 * When closed, `visible` and `enabled` are `false` so inactive popups never
 * intercept picking or Tab traversal.
 */
export class EditorPopupSurfaceWidget extends UIWidget {
  /** Surface discriminator (`"suggest"`, `"hover"`, `"find"`, etc.). */
  readonly kind: EditorPopupSurfaceKind;
  #state: unknown = null;
  #defaultWidth: number;
  #defaultHeight: number;

  constructor(editorId: string, kind: EditorPopupSurfaceKind) {
    const meta = SURFACE_META[kind];
    super({
      id: `${editorId}-widget-${kind}`,
      focusable: false,
      interactive: false,
      visible: false,
      enabled: false,
      accessibility: {
        role: meta.role,
        label: meta.label,
      },
    });
    this.kind = kind;
    this.#defaultWidth = meta.defaultWidth;
    this.#defaultHeight = meta.defaultHeight;
  }

  /** Latest immutable controller state snapshot bound to this surface. */
  get widgetState(): unknown {
    return this.#state;
  }

  /** Reports intrinsic popup dimensions to fourJS layout. */
  override measureIntrinsic(out: Vector2): void {
    out.set(this.#defaultWidth, this.#defaultHeight);
  }

  /** Synchronizes visibility, geometry, state snapshot, and notifies attached `WidgetSkin`s. */
  syncSurface(
    visible: boolean,
    state: unknown,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    this.#state = state;
    this.visible = visible;
    this.enabled = visible;
    this.interactive = visible;
    if (visible) {
      this.#defaultWidth = width;
      this.#defaultHeight = height;
      this.setMeasuredSize(width, height);
      this.applyLayout(x, y);
    }
    this.notifyContentChange();
  }
}

/** Collection of scene-graph {@link EditorPopupSurfaceWidget} surfaces owned by an editor. */
export type EditorWidgetSurfaceMap = Readonly<
  Record<EditorPopupSurfaceKind, EditorPopupSurfaceWidget>
>;

/** All state snapshots synchronized into {@link EditorWidgetsHost.sync}. */
export interface EditorWidgetsSyncSnapshot {
  readonly viewport: ViewportManager | null;
  readonly lineHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly suggest: SuggestWidgetState | null;
  readonly hover: HoverWidgetState | null;
  readonly signatureHelp: SignatureHelpWidgetState | null;
  readonly find: FindStateSnapshot | null;
  readonly commandPalette: CommandPaletteWidgetState;
  readonly peek: PeekWidgetState | null;
  readonly contextMenu: ContextMenuWidgetState;
  readonly rename: RenameWidgetState | null;
  readonly codeActions: CodeActionWidgetState | null;
  readonly contentWidgets: ContentWidgetManager;
  readonly overlayWidgets: OverlayWidgetManager;
  readonly viewZones: ViewZoneManager;
}

/** Combined interactive DOM callbacks supplied by {@link CodeEditor}. */
export interface EditorWidgetsHostCallbacks {
  readonly suggest: SuggestDOMCallbacks;
  readonly signatureHelp: SignatureHelpDOMCallbacks;
  readonly find: FindReplaceDOMCallbacks;
  readonly commandPalette: CommandPaletteDOMCallbacks;
  readonly peek: PeekPanelDOMCallbacks;
  readonly contextMenu: ContextMenuDOMCallbacks;
  readonly rename: RenameInputDOMCallbacks;
  readonly codeActions: CodeActionMenuDOMCallbacks;
}

const ALL_KINDS: readonly EditorPopupSurfaceKind[] = [
  "suggest",
  "hover",
  "signature-help",
  "find",
  "command-palette",
  "peek",
  "context-menu",
  "rename",
  "code-actions",
];

/**
 * Coordinates both fourJS scene-graph {@link EditorPopupSurfaceWidget} skins
 * and optional browser DOM interactive widget views for a {@link CodeEditor}.
 */
export class EditorWidgetsHost implements EditorDisposable {
  readonly #surfaces: Record<EditorPopupSurfaceKind, EditorPopupSurfaceWidget>;
  readonly #domRenderer: EditorDOMRenderer | null;
  readonly #suggestView: SuggestDOMView | null;
  readonly #hoverView: HoverDOMView | null;
  readonly #signatureView: SignatureHelpDOMView | null;
  readonly #findView: FindReplaceDOMView | null;
  readonly #paletteView: CommandPaletteDOMView | null;
  readonly #peekView: PeekPanelDOMView | null;
  readonly #contextMenuView: ContextMenuDOMView | null;
  readonly #renameView: RenameInputDOMView | null;
  readonly #codeActionView: CodeActionMenuDOMView | null;
  readonly #mountedContentWidgets = new Map<string, EditorDOMElementLike>();
  readonly #mountedOverlayWidgets = new Map<string, EditorDOMElementLike>();
  #disposed = false;

  constructor(
    editorId: string,
    domRenderer: EditorDOMRenderer | null,
    models: ModelRegistry,
    callbacks: EditorWidgetsHostCallbacks,
  ) {
    this.#domRenderer = domRenderer;

    const surfaceEntries = {} as Record<
      EditorPopupSurfaceKind,
      EditorPopupSurfaceWidget
    >;
    for (let i = 0; i < ALL_KINDS.length; i++) {
      const kind = ALL_KINDS[i];
      surfaceEntries[kind] = new EditorPopupSurfaceWidget(editorId, kind);
    }
    this.#surfaces = surfaceEntries;

    if (domRenderer !== null) {
      const doc = domRenderer.getDocument();
      const layer = domRenderer.getWidgetsLayer();
      this.#suggestView = new SuggestDOMView(doc, layer, callbacks.suggest);
      this.#hoverView = new HoverDOMView(doc, layer);
      this.#signatureView = new SignatureHelpDOMView(
        doc,
        layer,
        callbacks.signatureHelp,
      );
      this.#findView = new FindReplaceDOMView(doc, layer, callbacks.find);
      this.#paletteView = new CommandPaletteDOMView(
        doc,
        layer,
        callbacks.commandPalette,
        editorId,
      );
      this.#peekView = new PeekPanelDOMView(doc, layer, models, callbacks.peek);
      this.#contextMenuView = new ContextMenuDOMView(
        doc,
        layer,
        callbacks.contextMenu,
      );
      this.#renameView = new RenameInputDOMView(doc, layer, callbacks.rename);
      this.#codeActionView = new CodeActionMenuDOMView(
        doc,
        layer,
        callbacks.codeActions,
      );
    } else {
      this.#suggestView = null;
      this.#hoverView = null;
      this.#signatureView = null;
      this.#findView = null;
      this.#paletteView = null;
      this.#peekView = null;
      this.#contextMenuView = null;
      this.#renameView = null;
      this.#codeActionView = null;
    }
  }

  /** Returns the map of fourJS {@link EditorPopupSurfaceWidget} scene widgets. */
  getSurfaces(): EditorWidgetSurfaceMap {
    return this.#surfaces;
  }

  /** Returns `true` when `target` is inside any mounted interactive widget DOM subtree. */
  containsDOMTarget(target: unknown): boolean {
    if (this.#domRenderer === null || target === null || target === undefined) {
      return false;
    }
    const layer = this.#domRenderer.getWidgetsLayer();
    if (layer.contains) {
      return layer.contains(target);
    }
    return false;
  }

  /** Synchronizes all scene surfaces and DOM widget views against `snap`. */
  sync(snap: EditorWidgetsSyncSnapshot): void {
    if (this.#disposed) return;

    const anchorFor = (pos: Position | null): PopupAnchorCoords => {
      if (pos !== null && snap.viewport !== null) {
        const coords = snap.viewport.getCoordinatesForPosition(pos);
        return {
          left: coords.left,
          top: coords.top,
          lineHeight: coords.height,
          viewportWidth: snap.viewportWidth,
          viewportHeight: snap.viewportHeight,
        };
      }
      return {
        left: 48,
        top: 24,
        lineHeight: snap.lineHeight,
        viewportWidth: snap.viewportWidth,
        viewportHeight: snap.viewportHeight,
      };
    };

    // 1. Suggest
    const suggestAnchor = anchorFor(snap.suggest?.position ?? null);
    this.#surfaces.suggest.syncSurface(
      Boolean(snap.suggest?.visible && snap.suggest.items.length > 0),
      snap.suggest,
      suggestAnchor.left,
      suggestAnchor.top + suggestAnchor.lineHeight,
      280,
      200,
    );
    if (this.#suggestView !== null && snap.suggest !== null) {
      this.#suggestView.render(snap.suggest, suggestAnchor);
    }

    // 2. Hover
    const hoverAnchor = anchorFor(snap.hover?.position ?? null);
    this.#surfaces.hover.syncSurface(
      Boolean(snap.hover?.visible && snap.hover.contents.length > 0),
      snap.hover,
      hoverAnchor.left,
      Math.max(0, hoverAnchor.top - 96),
      320,
      96,
    );
    if (this.#hoverView !== null && snap.hover !== null) {
      this.#hoverView.render(snap.hover, hoverAnchor);
    }

    // 3. Signature help
    const sigAnchor = anchorFor(snap.signatureHelp?.position ?? null);
    this.#surfaces["signature-help"].syncSurface(
      Boolean(
        snap.signatureHelp?.visible &&
        snap.signatureHelp.help !== null &&
        snap.signatureHelp.help.signatures.length > 0,
      ),
      snap.signatureHelp,
      sigAnchor.left,
      Math.max(0, sigAnchor.top - 80),
      340,
      80,
    );
    if (this.#signatureView !== null && snap.signatureHelp !== null) {
      this.#signatureView.render(snap.signatureHelp, sigAnchor);
    }

    // 4. Find & Replace
    const findVisible = Boolean(snap.find?.isRevealed);
    this.#surfaces.find.syncSurface(
      findVisible,
      snap.find,
      Math.max(0, snap.viewportWidth - 356),
      4,
      340,
      snap.find?.isReplaceRevealed ? 68 : 36,
    );
    if (this.#findView !== null && snap.find !== null) {
      this.#findView.render(snap.find);
    }

    // 5. Command Palette
    const paletteWidth = Math.min(460, Math.max(240, snap.viewportWidth - 24));
    this.#surfaces["command-palette"].syncSurface(
      snap.commandPalette.visible,
      snap.commandPalette,
      Math.max(0, Math.floor((snap.viewportWidth - paletteWidth) / 2)),
      8,
      paletteWidth,
      240,
    );
    this.#paletteView?.render(snap.commandPalette);

    // 6. Peek Panel
    let peekTop = snap.lineHeight;
    let peekHeight = 10 * snap.lineHeight;
    if (snap.peek?.visible && snap.peek.anchorPosition !== null) {
      if (snap.viewport !== null) {
        const lineTop =
          snap.viewport.getTopForLineNumber(
            snap.peek.anchorPosition.lineNumber,
          ) - snap.viewport.getScrollTop();
        peekTop = lineTop + snap.lineHeight;
      }
      if (snap.peek.viewZoneId !== null) {
        const zone = snap.viewZones
          .getZones()
          .find((z) => z.id === snap.peek!.viewZoneId);
        if (zone) {
          peekHeight =
            zone.zone.heightInPx ??
            (zone.zone.heightInLines ?? 1) * snap.lineHeight;
        }
      }
    }
    this.#surfaces.peek.syncSurface(
      Boolean(snap.peek?.visible && snap.peek.results.length > 0),
      snap.peek,
      0,
      peekTop,
      snap.viewportWidth,
      peekHeight,
    );
    if (this.#peekView !== null && snap.peek !== null) {
      this.#peekView.render(snap.peek, peekTop, peekHeight);
    }

    // 7. Context Menu
    this.#surfaces["context-menu"].syncSurface(
      snap.contextMenu.visible && snap.contextMenu.items.length > 0,
      snap.contextMenu,
      snap.contextMenu.x,
      snap.contextMenu.y,
      210,
      Math.min(300, snap.contextMenu.items.length * 26 + 12),
    );
    this.#contextMenuView?.render(
      snap.contextMenu,
      snap.viewportWidth,
      snap.viewportHeight,
    );

    // 8. Rename Input
    const renameAnchor = anchorFor(
      snap.rename?.range ? snap.rename.range.getStartPosition() : null,
    );
    this.#surfaces.rename.syncSurface(
      Boolean(snap.rename?.visible),
      snap.rename,
      renameAnchor.left,
      renameAnchor.top + renameAnchor.lineHeight,
      200,
      36,
    );
    if (this.#renameView !== null && snap.rename !== null) {
      this.#renameView.render(snap.rename, renameAnchor);
    }

    // 9. Code Actions
    const actionAnchor = anchorFor(
      snap.codeActions?.range
        ? snap.codeActions.range.getStartPosition()
        : null,
    );
    this.#surfaces["code-actions"].syncSurface(
      Boolean(snap.codeActions?.visible && snap.codeActions.actions.length > 0),
      snap.codeActions,
      actionAnchor.left,
      actionAnchor.top + actionAnchor.lineHeight,
      220,
      120,
    );
    if (this.#codeActionView !== null && snap.codeActions !== null) {
      this.#codeActionView.render(snap.codeActions, actionAnchor);
    }

    // 10. View Zones & External Content / Overlay Widgets (DOM mode)
    if (this.#domRenderer !== null) {
      this.#syncViewZonesDOM(snap);
      this.#syncExternalWidgetsDOM(snap, anchorFor);
    }
  }

  /** Disposes all DOM widget views, external mounts, and scene surfaces. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#suggestView?.dispose();
    this.#hoverView?.dispose();
    this.#signatureView?.dispose();
    this.#findView?.dispose();
    this.#paletteView?.dispose();
    this.#peekView?.dispose();
    this.#contextMenuView?.dispose();
    this.#renameView?.dispose();
    this.#codeActionView?.dispose();

    for (const el of this.#mountedContentWidgets.values()) {
      el.remove();
    }
    this.#mountedContentWidgets.clear();

    for (const el of this.#mountedOverlayWidgets.values()) {
      el.remove();
    }
    this.#mountedOverlayWidgets.clear();

    for (let i = 0; i < ALL_KINDS.length; i++) {
      this.#surfaces[ALL_KINDS[i]].dispose();
    }
  }

  #syncViewZonesDOM(snap: EditorWidgetsSyncSnapshot): void {
    if (this.#domRenderer === null || snap.viewport === null) return;
    const scrollTop = snap.viewport.getScrollTop();
    const zones = snap.viewZones.getZones();
    const projected: {
      readonly id: string;
      readonly topPx: number;
      readonly heightPx: number;
      readonly domNode: unknown;
    }[] = [];

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!isDOMElementLike(z.zone.domNode)) continue;
      const heightPx =
        z.zone.heightInPx ?? (z.zone.heightInLines ?? 1) * snap.lineHeight;
      const afterLine = z.zone.afterLineNumber;
      const topPx =
        afterLine <= 0
          ? -scrollTop
          : snap.viewport.getTopForLineNumber(afterLine) -
            scrollTop +
            snap.lineHeight;
      projected.push({
        id: z.id,
        topPx,
        heightPx,
        domNode: z.zone.domNode,
      });
    }

    this.#domRenderer.renderViewZones(projected);
  }

  #syncExternalWidgetsDOM(
    snap: EditorWidgetsSyncSnapshot,
    anchorFor: (pos: Position | null) => PopupAnchorCoords,
  ): void {
    if (this.#domRenderer === null) return;

    const contentLayer = this.#domRenderer.getContentWidgetsLayer();
    const activeContent = new Set<string>();
    const contentList = snap.contentWidgets.getContentWidgets();
    for (let i = 0; i < contentList.length; i++) {
      const widget = contentList[i];
      const id = widget.getId();
      const node = widget.getDomNode();
      if (!isDOMElementLike(node)) continue;
      activeContent.add(id);
      if (!this.#mountedContentWidgets.has(id)) {
        node.style.position = "absolute";
        node.style.pointerEvents = "auto";
        contentLayer.appendChild(node);
        this.#mountedContentWidgets.set(id, node);
      }
      const pos = widget.getPosition();
      if (pos?.position) {
        const coords = anchorFor(
          snap.viewport
            ? snap.viewport.getPositionAtCoordinates(0, 0) &&
                (pos.position as Position)
            : null,
        );
        const pref = pos.preference[0];
        node.style.display = "";
        node.style.left = `${coords.left}px`;
        node.style.top =
          pref === ContentWidgetPositionPreference.ABOVE
            ? `${Math.max(0, coords.top - coords.lineHeight)}px`
            : `${coords.top + coords.lineHeight}px`;
      } else {
        node.style.display = "none";
      }
    }
    for (const [id, el] of this.#mountedContentWidgets) {
      if (!activeContent.has(id)) {
        el.remove();
        this.#mountedContentWidgets.delete(id);
      }
    }

    const overlayLayer = this.#domRenderer.getOverlayWidgetsLayer();
    const activeOverlay = new Set<string>();
    const overlayList = snap.overlayWidgets.getOverlayWidgets();
    for (let i = 0; i < overlayList.length; i++) {
      const widget = overlayList[i];
      const id = widget.getId();
      const node = widget.getDomNode();
      if (!isDOMElementLike(node)) continue;
      activeOverlay.add(id);
      if (!this.#mountedOverlayWidgets.has(id)) {
        node.style.position = "absolute";
        node.style.pointerEvents = "auto";
        overlayLayer.appendChild(node);
        this.#mountedOverlayWidgets.set(id, node);
      }
      const pos = widget.getPosition();
      if (!pos) {
        node.style.display = "none";
        continue;
      }
      node.style.display = "";
      if (pos.preference === OverlayWidgetPositionPreference.TOP_RIGHT_CORNER) {
        node.style.top = "4px";
        node.style.right = "16px";
      } else if (
        pos.preference === OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER
      ) {
        node.style.bottom = "4px";
        node.style.right = "16px";
      } else if (
        pos.preference === OverlayWidgetPositionPreference.TOP_CENTER
      ) {
        node.style.top = "8px";
        node.style.left = "50%";
      }
    }
    for (const [id, el] of this.#mountedOverlayWidgets) {
      if (!activeOverlay.has(id)) {
        el.remove();
        this.#mountedOverlayWidgets.delete(id);
      }
    }
  }
}
