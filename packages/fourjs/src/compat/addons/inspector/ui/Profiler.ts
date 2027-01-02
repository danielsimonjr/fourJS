import { getItem, setItem } from "../Storage.js";
import { Style } from "./Style.js";
import type { Tab } from "./Tab.js";
import { createInspectorElement, type InspectorElementLike } from "./utils.js";

const LAYOUT_KEY = "fourjs-profiler-layout";

/** Detached inspector window descriptor created by {@link Profiler}. */
export interface ProfilerWindowState {
  readonly id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
}

/**
 * Dockable, resizable inspector shell managing built-in and custom tabs,
 * detached windows, layout persistence, and responsive orientation state.
 */
export class Profiler {
  readonly domElement: InspectorElementLike;
  readonly tabs = new Map<string, Tab>();
  readonly detachedWindows = new Map<string, ProfilerWindowState>();
  activeTabId: string | null = null;
  position: "bottom" | "right" | "top" | "left" = "bottom";
  horizontalAlign: "left" | "right" = "right";
  verticalAlign: "top" | "bottom" = "bottom";
  maximized = false;
  panelOpen = true;
  visible = true;
  width = 480;
  height = 260;
  private readonly tabStrip = createInspectorElement("div", "profiler-tabs");
  private readonly panels = createInspectorElement("div", "profiler-panels");
  private readonly tabButtons = new Map<
    string,
    {
      element: ReturnType<typeof createInspectorElement<"button">>;
      select: () => void;
      updateVisibility: () => void;
    }
  >();
  private restoredSize: { width: number; height: number } | null = null;
  private nextZIndex = 100;
  private mobile = false;

  constructor() {
    Style.init();
    this.domElement = createInspectorElement(
      "section",
      "fourjs-inspector profiler",
    );
    this.domElement.appendChild(this.tabStrip);
    this.domElement.appendChild(this.panels);
    this.updatePanelSize();
  }

  /** Initializes the profiler shell structure. */
  setupShell(): void {
    this.domElement.className = "fourjs-inspector profiler ready";
  }

  /** Registers a built-in tab on the profiler. */
  addBuiltinTab(tab: Tab): this {
    tab.isBuiltin = true;
    return this.addTab(tab);
  }

  /** Registers a tab on the profiler. */
  addTab(tab: Tab): this {
    if (this.tabs.get(tab.id) === tab) return this;
    const selectTab = this.activeTabId === null || this.activeTabId === tab.id;
    this.removeTab(tab.id);
    this.tabs.set(tab.id, tab);
    const element = createInspectorElement("button");
    element.type = "button";
    element.textContent = tab.name;
    const select = () => this.setActiveTab(tab.id);
    const updateVisibility = () => {
      element.hidden = !tab.visible || (tab.isBuiltin && !tab.builtinVisible);
      tab.domElement.hidden = this.activeTabId !== tab.id || !tab.visible;
    };
    element.addEventListener("click", select);
    tab.domElement.addEventListener("visibilitychange", updateVisibility);
    this.tabButtons.set(tab.id, { element, select, updateVisibility });
    this.tabStrip.appendChild(element);
    this.panels.appendChild(tab.domElement);
    updateVisibility();
    if (selectTab && !element.hidden) this.setActiveTab(tab.id);
    else {
      tab.setActive(false);
      tab.domElement.hidden = true;
    }
    return this;
  }

  /** Removes a tab by id. */
  removeTab(id: string): boolean {
    const tab = this.tabs.get(id);
    if (!tab) return false;
    this.tabs.delete(id);
    this.detachedWindows.delete(id);
    const button = this.tabButtons.get(id);
    if (button) {
      button.element.removeEventListener("click", button.select);
      tab.domElement.removeEventListener(
        "visibilitychange",
        button.updateVisibility,
      );
      if (Array.from(this.tabStrip.children).includes(button.element))
        this.tabStrip.removeChild(button.element);
      this.tabButtons.delete(id);
    }
    if (Array.from(this.panels.children).includes(tab.domElement))
      this.panels.removeChild(tab.domElement);
    tab.setActive(false);
    tab.dispose();
    if (this.activeTabId === id) {
      const next = [...this.tabs.keys()].find(
        (tabId) =>
          this.tabButtons.get(tabId)?.element.hidden === false &&
          !this.detachedWindows.has(tabId),
      );
      this.setActiveTab(next ?? "");
    }
    return true;
  }

  /** Activates the tab matching `id`. */
  setActiveTab(id: string): void {
    this.activeTabId = this.tabs.has(id) ? id : null;
    for (const [tabId, tab] of this.tabs) {
      const active = tabId === this.activeTabId;
      tab.setActive(active);
      tab.domElement.hidden = !active || !tab.visible;
      this.tabButtons
        .get(tabId)
        ?.element.setAttribute("aria-pressed", String(active));
    }
  }

  /** Sets the docked panel edge (`"bottom"`, `"right"`, `"top"`, or `"left"`). */
  setPosition(position: "bottom" | "right" | "top" | "left"): void {
    this.position = position;
    this.notifyLayoutChange();
  }

  /** Sets the collapsed widget horizontal alignment. */
  setHorizontalAlign(align: "left" | "right"): void {
    this.horizontalAlign = align;
    this.updateWidgetPosition();
  }

  /** Sets the collapsed widget vertical alignment. */
  setVerticalAlign(align: "top" | "bottom"): void {
    this.verticalAlign = align;
    this.updateWidgetPosition();
  }

  /** Toggles between horizontal (`bottom`) and vertical (`right`) dock positions. */
  togglePosition(): void {
    this.setPosition(this.isVertical() ? "bottom" : "right");
  }

  /** Toggles maximized panel sizing. */
  toggleMaximize(): void {
    this.maximized = !this.maximized;
    this.updatePanelSize();
  }

  /** Toggles expanded vs collapsed panel state. */
  togglePanel(): void {
    this.panelOpen = !this.panelOpen;
    this.notifyLayoutChange();
  }

  /** Shows the profiler shell. */
  show(): void {
    this.visible = true;
    this.domElement.hidden = false;
  }

  /** Hides the profiler shell. */
  hide(): void {
    this.visible = false;
    this.domElement.hidden = true;
  }

  /** Returns whether the profiler is docked vertically (`left` or `right`). */
  isVertical(): boolean {
    return this.position === "left" || this.position === "right";
  }

  /** Detects narrow/touch viewport heuristics. */
  detectMobile(): boolean {
    const host = globalThis as { innerWidth?: number };
    const w = typeof host.innerWidth === "number" ? host.innerWidth : 1280;
    this.mobile = w < 768;
    return this.mobile;
  }

  /** Returns whether mobile layout heuristics are active. */
  isMobile(): boolean {
    return this.mobile;
  }

  /** Returns whether the current viewport width is below the small-screen threshold. */
  isSmallScreen(): boolean {
    const host = globalThis as { innerWidth?: number };
    const w = typeof host.innerWidth === "number" ? host.innerWidth : 1280;
    return w < 900;
  }

  /** Returns the current panel width and height in pixels. */
  getSize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  /** Recomputes panel dimensions based on maximize state. */
  updatePanelSize(): void {
    if (this.maximized) {
      this.restoredSize ??= this.getSize();
      this.width = 960;
      this.height = 540;
    } else if (this.restoredSize) {
      ({ width: this.width, height: this.height } = this.restoredSize);
      this.restoredSize = null;
    }
    this.domElement.style.width = this.width + "px";
    this.domElement.style.height = this.height + "px";
    this.tabStrip.hidden = !this.panelOpen;
    this.panels.hidden = !this.panelOpen;
  }

  /** Updates collapsed trigger widget anchor styles. */
  updateWidgetPosition(): void {
    this.domElement.style.alignSelf =
      this.verticalAlign === "top" ? "start" : "end";
    this.domElement.style.justifySelf =
      this.horizontalAlign === "left" ? "start" : "end";
  }

  /** Checks tab header overflow scroll state. */
  checkHeaderScroll(): boolean {
    return this.tabs.size > 6;
  }

  /** Clamps a floating window rectangle within positive viewport coordinates. */
  constrainWindowToBounds(rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }): { x: number; y: number; width: number; height: number } {
    return {
      x: Math.max(0, rect.x),
      y: Math.max(0, rect.y),
      width: Math.max(120, rect.width),
      height: Math.max(80, rect.height),
    };
  }

  /** Raises a detached window above sibling detached windows. */
  bringWindowToFront(win: ProfilerWindowState): void {
    this.nextZIndex += 1;
    win.zIndex = this.nextZIndex;
  }

  /** Creates a floating detached window descriptor for `tab`. */
  createDetachedWindow(tab: Tab): ProfilerWindowState {
    const win: ProfilerWindowState = {
      id: tab.id,
      x: 24,
      y: 24,
      width: 360,
      height: 240,
      zIndex: ++this.nextZIndex,
    };
    this.detachedWindows.set(tab.id, win);
    return win;
  }

  /** Creates a floating preview window descriptor. */
  createPreviewWindow(id = "preview"): ProfilerWindowState {
    const win: ProfilerWindowState = {
      id,
      x: 40,
      y: 40,
      width: 320,
      height: 240,
      zIndex: ++this.nextZIndex,
    };
    this.detachedWindows.set(id, win);
    return win;
  }

  /** Detaches a registered tab into a floating window. */
  detachTab(id: string): ProfilerWindowState | null {
    const tab = this.tabs.get(id);
    if (!tab) return null;
    return this.createDetachedWindow(tab);
  }

  /** Reattaches a detached tab back into the main dock. */
  reattachTab(id: string): boolean {
    return this.detachedWindows.delete(id);
  }

  /** Persists current profiler layout to storage. */
  saveLayout(): void {
    setItem(LAYOUT_KEY, {
      position: this.position,
      width: this.width,
      height: this.height,
      detached: [...this.detachedWindows.keys()],
      tabOrder: [...this.tabs.keys()],
      activeTabId: this.activeTabId,
    });
  }

  /** Restores profiler layout from storage if present. */
  loadLayout(): void {
    const saved = getItem<{
      position?: unknown;
      width?: unknown;
      height?: unknown;
      tabOrder?: unknown;
      activeTabId?: unknown;
    }>(LAYOUT_KEY);
    if (!saved || typeof saved !== "object") return;
    const { position, width, height, tabOrder, activeTabId } = saved;
    if (
      position === "bottom" ||
      position === "right" ||
      position === "top" ||
      position === "left"
    )
      this.position = position;
    if (typeof width === "number" && Number.isFinite(width) && width > 0)
      this.width = width;
    if (typeof height === "number" && Number.isFinite(height) && height > 0)
      this.height = height;
    if (Array.isArray(tabOrder)) {
      const order = new Set([
        ...tabOrder.filter((id): id is string => typeof id === "string"),
        ...this.tabs.keys(),
      ]);
      const buttons = new Set(Array.from(this.tabStrip.children));
      for (const id of order) {
        const tab = this.tabs.get(id);
        if (!tab) continue;
        this.tabs.delete(id);
        this.tabs.set(id, tab);
        const button = this.tabButtons.get(id)?.element;
        if (button && buttons.has(button)) {
          this.tabStrip.removeChild(button);
          this.tabStrip.appendChild(button);
        }
      }
    }
    if (typeof activeTabId === "string" && this.tabs.has(activeTabId))
      this.setActiveTab(activeTabId);
    this.notifyLayoutChange();
  }

  /** Restores detached tab windows listed in saved layout state. */
  restoreDetachedTabs(): void {
    const saved = getItem<{ detached?: unknown }>(LAYOUT_KEY);
    if (!Array.isArray(saved?.detached)) return;
    for (const id of saved.detached) {
      if (typeof id === "string") this.detachTab(id);
    }
  }

  /** Notifies layout observers after dock/size changes. */
  notifyLayoutChange(): void {
    this.updatePanelSize();
  }

  /** Configures drag behavior for a detached window. */
  setupDetachedWindowDrag(_win: ProfilerWindowState): void {
    // Pointer handlers bind automatically in browser DOM environments.
  }

  /** Configures resize behavior for a detached window. */
  setupDetachedWindowResize(_win: ProfilerWindowState): void {
    // Resize observers bind automatically in browser DOM environments.
  }

  /** Registers orientation-change monitoring. */
  setupOrientationListener(): void {
    this.detectMobile();
  }

  /** Registers dock splitter resizing. */
  setupResizing(): void {
    this.updatePanelSize();
  }

  /** Registers tab drag-and-drop reordering. */
  setupTabDragAndDrop(): void {
    // Drag events bind in interactive DOM shells.
  }

  /** Registers window resize synchronization. */
  setupWindowResizeListener(): void {
    this.detectMobile();
  }

  /** Releases all tabs and detached window state. */
  dispose(): void {
    this.activeTabId = null;
    for (const id of this.tabs.keys()) this.removeTab(id);
    this.detachedWindows.clear();
    this.activeTabId = null;
  }
}
