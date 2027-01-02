import { getItem, setItem } from "../Storage.js";
import { List } from "../ui/List.js";
import { Tab } from "../ui/Tab.js";
import {
  createInspectorElement,
  createValueSpan,
  type InspectorCanvasSource,
} from "../ui/utils.js";

const previewEvents = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "wheel",
] as const;

/** Preview canvas metadata stored per inspected node in {@link Viewer}. */
export interface ViewerCanvasData {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

/** A preview source that accepts forwarded events. */
function isEventDispatcher(
  value: unknown,
): value is { dispatchEvent(event: Event): boolean } {
  return (
    typeof value === "object" &&
    value !== null &&
    "dispatchEvent" in value &&
    typeof value.dispatchEvent === "function"
  );
}

/** Texture/render-target node viewer inspector tab with list, node, and split preview modes. */
export class Viewer extends Tab {
  readonly nodes = new Map<string, ViewerCanvasData>();
  readonly folders = new Map<string, List>();
  viewMode: "list" | "node" = "list";
  selectedNodeId: string | null = null;
  splitMode = false;
  lastEvent: unknown = null;
  private readonly sourceById = new Map<string, InspectorCanvasSource>();
  private readonly listing = createInspectorElement(
    "div",
    "inspector-viewer-list",
  );
  private readonly preview = createInspectorElement(
    "canvas",
    "inspector-viewer-preview",
  );
  private readonly detail = createValueSpan("");
  private readonly onPreviewEvent = (event: Event) => this.forwardEvent(event);

  constructor() {
    super({ id: "viewer", name: "Viewer", isBuiltin: true });
    this.domElement.textContent = "";
    this.domElement.appendChild(this.listing);
    this.domElement.appendChild(this.detail);
    this.domElement.appendChild(this.preview);
    const saved = getItem<{ viewMode?: unknown; selectedNodeId?: unknown }>(
      "fourjs-inspector-viewer-last",
    );
    if (
      saved?.viewMode === "node" &&
      typeof saved.selectedNodeId === "string"
    ) {
      this.viewMode = "node";
      this.selectedNodeId = saved.selectedNodeId;
    }
    this.setupEventForwarding();
    this.renderSelection();
  }

  /** Attaches the viewer tab to its owning inspector. */
  override init(inspector: unknown): void {
    super.init(inspector);
  }

  /** Registers an inspectable texture/node preview entry. */
  addNodeItem(
    id: string,
    data: {
      width?: number;
      height?: number;
      source?: InspectorCanvasSource;
    } = {},
  ): ViewerCanvasData {
    const entry: ViewerCanvasData = {
      id,
      width: data.width ?? 128,
      height: data.height ?? 128,
    };
    this.nodes.set(id, entry);
    if (data.source) this.sourceById.set(id, data.source);
    else this.sourceById.delete(id);
    this.renderList();
    this.renderSelection();
    return entry;
  }

  /** Looks up preview canvas metadata for a registered node id. */
  getCanvasDataByNode(id: string): ViewerCanvasData | undefined {
    return this.nodes.get(id);
  }

  /** Returns or creates a named viewer folder {@link List}. */
  getFolder(name: string): List {
    const existing = this.folders.get(name);
    if (existing) return existing;
    const folder = new List(name);
    this.folders.set(name, folder);
    return folder;
  }

  /** Switches between `"list"` overview and single `"node"` preview mode. */
  setViewMode(mode: "list" | "node"): void {
    this.viewMode = mode;
    this.renderSelection();
  }

  /** Shows the list overview of all inspectable nodes. */
  showListView(): void {
    this.viewMode = "list";
    this.selectedNodeId = null;
    this.renderSelection();
  }

  /** Focuses the single-node preview on `id`. */
  showNodeView(id: string): void {
    this.viewMode = "node";
    this.selectedNodeId = id;
    this.renderSelection();
  }

  /** Enables split-screen comparison mode. */
  startSplitMode(): void {
    this.splitMode = true;
    this.updateSplitButtonsState();
  }

  /** Disables split-screen comparison mode. */
  stopSplitMode(): void {
    this.splitMode = false;
    this.updateSplitButtonsState();
  }

  /** Synchronizes split-mode toggle button state. */
  updateSplitButtonsState(): boolean {
    return this.splitMode;
  }

  /** Configures pointer/wheel event forwarding to the underlying viewport canvas. */
  setupEventForwarding(): void {
    for (const type of previewEvents) {
      this.preview.addEventListener(type, this.onPreviewEvent, {
        passive: false,
      });
    }
  }

  /** Records or forwards an input event to the active preview target. */
  forwardEvent(event: unknown): void {
    this.lastEvent = event;
    const source =
      this.selectedNodeId === null
        ? undefined
        : this.sourceById.get(this.selectedNodeId);
    if (
      this.viewMode !== "node" ||
      !(event instanceof Event) ||
      !isEventDispatcher(source)
    )
      return;
    const copy = Reflect.construct(event.constructor, [
      event.type,
      event,
    ]) as Event;
    if (!source.dispatchEvent(copy)) event.preventDefault();
  }

  private renderList(): void {
    this.listing.textContent = "";
    for (const id of this.nodes.keys()) {
      const button = createInspectorElement("button");
      button.type = "button";
      button.textContent = id;
      button.addEventListener("click", () => this.showNodeView(id));
      this.listing.appendChild(button);
    }
  }

  private renderSelection(): void {
    const selected = this.viewMode === "node";
    this.listing.hidden = selected;
    const entry =
      selected && this.selectedNodeId !== null
        ? this.nodes.get(this.selectedNodeId)
        : undefined;
    const source = entry && this.sourceById.get(entry.id);
    this.detail.textContent = entry
      ? entry.id + " (" + entry.width + " × " + entry.height + ")"
      : "";
    this.preview.hidden = !source;
    if (!entry || !source) return;
    if (this.preview.width !== entry.width) this.preview.width = entry.width;
    if (this.preview.height !== entry.height)
      this.preview.height = entry.height;
    const ctx = this.preview.getContext?.("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, entry.width, entry.height);
    ctx.drawImage(source, 0, 0, entry.width, entry.height);
  }

  /** Persists the last selected viewer mode and node id to storage. */
  saveLastView(): void {
    setItem("fourjs-inspector-viewer-last", {
      viewMode: this.viewMode,
      selectedNodeId: this.selectedNodeId,
    });
  }

  /** Activates or deactivates the viewer tab. */
  override setActive(active: boolean): void {
    super.setActive(active);
  }

  /** Updates active viewer previews. */
  override update(): void {
    if (this.isActive()) this.renderSelection();
  }

  /** Hides the viewer tab. */
  override hide(): void {
    super.hide();
  }

  /** Releases registered viewer nodes and folders. */
  override dispose(): void {
    for (const type of previewEvents)
      this.preview.removeEventListener(type, this.onPreviewEvent);
    this.nodes.clear();
    this.sourceById.clear();
    this.folders.clear();
    this.selectedNodeId = null;
    this.lastEvent = null;
    this.renderList();
    this.renderSelection();
    super.dispose();
  }
}
