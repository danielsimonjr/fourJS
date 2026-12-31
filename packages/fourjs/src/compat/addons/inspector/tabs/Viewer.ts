import { setItem } from "../Storage.js";
import { List } from "../ui/List.js";
import { Tab } from "../ui/Tab.js";

/** Preview canvas metadata stored per inspected node in {@link Viewer}. */
export interface ViewerCanvasData {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

/** Texture/render-target node viewer inspector tab with list, node, and split preview modes. */
export class Viewer extends Tab {
  readonly nodes = new Map<string, ViewerCanvasData>();
  readonly folders = new Map<string, List>();
  viewMode: "list" | "node" = "list";
  selectedNodeId: string | null = null;
  splitMode = false;
  lastEvent: unknown = null;

  constructor() {
    super({ id: "viewer", name: "Viewer", isBuiltin: true });
  }

  /** Attaches the viewer tab to its owning inspector. */
  override init(inspector: unknown): void {
    super.init(inspector);
  }

  /** Registers an inspectable texture/node preview entry. */
  addNodeItem(
    id: string,
    data: { width?: number; height?: number } = {},
  ): ViewerCanvasData {
    const entry: ViewerCanvasData = {
      id,
      width: data.width ?? 128,
      height: data.height ?? 128,
    };
    this.nodes.set(id, entry);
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
  }

  /** Shows the list overview of all inspectable nodes. */
  showListView(): void {
    this.viewMode = "list";
    this.selectedNodeId = null;
  }

  /** Focuses the single-node preview on `id`. */
  showNodeView(id: string): void {
    this.viewMode = "node";
    this.selectedNodeId = id;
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
    // Browser listeners attach when mounted into a DOM viewport.
  }

  /** Records or forwards an input event to the active preview target. */
  forwardEvent(event: unknown): void {
    this.lastEvent = event;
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
    super.update();
  }

  /** Hides the viewer tab. */
  override hide(): void {
    super.hide();
  }

  /** Releases registered viewer nodes and folders. */
  override dispose(): void {
    this.nodes.clear();
    this.folders.clear();
    this.selectedNodeId = null;
    super.dispose();
  }
}
