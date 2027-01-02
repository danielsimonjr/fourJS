import { getItem, setItem } from "../Storage.js";
import { List } from "../ui/List.js";
import { Style } from "../ui/Style.js";
import { Tab } from "../ui/Tab.js";
import {
  createInspectorElement,
  createValueSpan,
  type InspectorCanvas,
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
  private readonly comparison = createInspectorElement(
    "canvas",
    "inspector-viewer-comparison",
  );
  private readonly splitToggle = createInspectorElement("button");
  private readonly compareSelect = createInspectorElement("select");
  private readonly detail = createValueSpan("");
  private readonly onPreviewEvent = (event: Event) => this.forwardEvent(event);
  private readonly onComparisonEvent = (event: Event) =>
    this.forwardTo(event, this.comparisonId);
  private readonly onToggleSplit = () =>
    this.splitMode ? this.stopSplitMode() : this.startSplitMode();
  private readonly onCompareChange = () => {
    this.comparisonId = this.compareSelect.value;
    this.renderSelection();
  };
  private comparisonId: string | null = null;

  constructor() {
    super({ id: "viewer", name: "Viewer", isBuiltin: true });
    Style.init();
    this.domElement.textContent = "";
    this.domElement.appendChild(this.listing);
    this.domElement.appendChild(this.detail);
    this.domElement.appendChild(this.preview);
    this.domElement.appendChild(this.comparison);
    this.splitToggle.type = "button";
    this.splitToggle.addEventListener("click", this.onToggleSplit);
    this.compareSelect.setAttribute("aria-label", "Comparison node");
    this.compareSelect.addEventListener("change", this.onCompareChange);
    this.domElement.appendChild(this.splitToggle);
    this.domElement.appendChild(this.compareSelect);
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
    this.updateComparisonChoices();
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
    if (mode === "list") this.splitMode = false;
    this.renderSelection();
  }

  /** Shows the list overview of all inspectable nodes. */
  showListView(): void {
    this.selectedNodeId = null;
    this.setViewMode("list");
  }

  /** Focuses the single-node preview on `id`. */
  showNodeView(id: string): void {
    this.viewMode = "node";
    this.selectedNodeId = id;
    this.updateComparisonChoices();
    this.renderSelection();
  }

  /** Enables split-screen comparison mode. */
  startSplitMode(): void {
    this.splitMode = true;
    if (this.selectedNodeId === null || !this.nodes.has(this.selectedNodeId))
      this.selectedNodeId = this.nodes.keys().next().value ?? null;
    this.viewMode = "node";
    this.updateComparisonChoices();
    this.renderSelection();
  }

  /** Disables split-screen comparison mode. */
  stopSplitMode(): void {
    this.splitMode = false;
    this.renderSelection();
  }

  /** Synchronizes split-mode toggle button state. */
  updateSplitButtonsState(): boolean {
    this.splitToggle.textContent = this.splitMode
      ? "Stop comparison"
      : "Compare nodes";
    this.splitToggle.setAttribute("aria-pressed", String(this.splitMode));
    this.splitToggle.hidden = !this.splitMode && this.nodes.size < 2;
    this.compareSelect.hidden = !this.splitMode || this.comparisonId === null;
    return this.splitMode;
  }

  /** Configures pointer/wheel event forwarding to the underlying viewport canvas. */
  setupEventForwarding(): void {
    for (const type of previewEvents) {
      this.preview.addEventListener(type, this.onPreviewEvent, {
        passive: false,
      });
      this.comparison.addEventListener(type, this.onComparisonEvent, {
        passive: false,
      });
    }
  }

  /** Records or forwards an input event to the active preview target. */
  forwardEvent(event: unknown): void {
    this.forwardTo(event, this.selectedNodeId);
  }

  private forwardTo(event: unknown, id: string | null): void {
    this.lastEvent = event;
    const source = id === null ? undefined : this.sourceById.get(id);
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

  private updateComparisonChoices(): void {
    const choices = [...this.nodes.keys()].filter(
      (id) => id !== this.selectedNodeId,
    );
    if (this.comparisonId === null || !choices.includes(this.comparisonId))
      this.comparisonId = choices[0] ?? null;
    this.compareSelect.textContent = "";
    for (const id of choices) {
      const option = createInspectorElement("option");
      option.value = id;
      option.textContent = id;
      this.compareSelect.appendChild(option);
    }
    this.compareSelect.value = this.comparisonId ?? "";
  }

  private renderSelection(): void {
    const entry =
      this.viewMode === "node" && this.selectedNodeId !== null
        ? this.nodes.get(this.selectedNodeId)
        : undefined;
    const comparison =
      this.splitMode && this.comparisonId !== null
        ? this.nodes.get(this.comparisonId)
        : undefined;
    this.listing.hidden = entry !== undefined && !this.splitMode;
    this.detail.textContent = [entry, comparison]
      .filter((item) => item !== undefined)
      .map(({ id, width, height }) => `${id} (${width} × ${height})`)
      .join(" | ");
    this.domElement.className = comparison
      ? "inspector-tab inspector-viewer-split"
      : "inspector-tab";
    this.updateSplitButtonsState();
    this.drawPreview(this.preview, entry);
    this.drawPreview(this.comparison, comparison);
  }

  private drawPreview(canvas: InspectorCanvas, entry?: ViewerCanvasData): void {
    const source = entry && this.sourceById.get(entry.id);
    canvas.hidden = !source;
    if (!entry || !source) return;
    if (canvas.width !== entry.width) canvas.width = entry.width;
    if (canvas.height !== entry.height) canvas.height = entry.height;
    const ctx = canvas.getContext?.("2d");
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
    for (const type of previewEvents) {
      this.preview.removeEventListener(type, this.onPreviewEvent);
      this.comparison.removeEventListener(type, this.onComparisonEvent);
    }
    this.splitToggle.removeEventListener("click", this.onToggleSplit);
    this.compareSelect.removeEventListener("change", this.onCompareChange);
    this.splitMode = false;
    this.nodes.clear();
    this.sourceById.clear();
    this.folders.clear();
    this.selectedNodeId = null;
    this.lastEvent = null;
    this.renderList();
    this.updateComparisonChoices();
    this.renderSelection();
    super.dispose();
  }
}
