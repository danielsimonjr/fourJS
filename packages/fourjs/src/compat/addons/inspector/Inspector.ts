import { getItem, setItem } from "./Storage.js";
import { Console } from "./tabs/Console.js";
import { Memory } from "./tabs/Memory.js";
import { Parameters } from "./tabs/Parameters.js";
import { Performance } from "./tabs/Performance.js";
import { Settings } from "./tabs/Settings.js";
import { Timeline } from "./tabs/Timeline.js";
import { Viewer } from "./tabs/Viewer.js";
import type { List } from "./ui/List.js";
import { Profiler } from "./ui/Profiler.js";
import type { Tab } from "./ui/Tab.js";
import type { InspectorElementLike } from "./ui/utils.js";

export { getItem, setItem };

/**
 * Full Three.js r187 runtime inspector coordinating built-in Console, Memory,
 * Parameters, Performance, Settings, Timeline, and Viewer tabs on top of native
 * fourJS diagnostic counters.
 */
export class Inspector {
  readonly profiler: Profiler;
  readonly consoleTab: Console;
  readonly memoryTab: Memory;
  readonly parametersTab: Parameters;
  readonly performanceTab: Performance;
  readonly settingsTab: Settings;
  readonly timelineTab: Timeline;
  readonly viewerTab: Viewer;
  renderer: unknown = null;
  private readonly deltaHistory: number[] = [];
  private readonly consoleOnceKeys = new Set<string>();
  private readonly extensionCallbacks = new Map<
    string,
    Array<(active: boolean) => void>
  >();
  private lastStats: Record<string, unknown> = {};

  constructor() {
    this.profiler = new Profiler();
    this.consoleTab = new Console();
    this.memoryTab = new Memory();
    this.parametersTab = new Parameters();
    this.performanceTab = new Performance();
    this.settingsTab = new Settings();
    this.timelineTab = new Timeline();
    this.viewerTab = new Viewer();

    for (const tab of [
      this.performanceTab,
      this.memoryTab,
      this.parametersTab,
      this.consoleTab,
      this.timelineTab,
      this.viewerTab,
      this.settingsTab,
    ]) {
      tab.init(this);
      this.profiler.addBuiltinTab(tab);
    }
  }

  /** Root inspector element handle. */
  get domElement(): InspectorElementLike {
    return this.profiler.domElement;
  }

  /** Attaches the inspected renderer to the inspector and its timeline tab. */
  setRenderer(renderer: unknown): void {
    this.renderer = renderer;
    this.timelineTab.setRenderer(renderer);
  }

  /** Adds a custom tab to the inspector shell. */
  addTab(tab: Tab): this {
    tab.init(this);
    this.profiler.addTab(tab);
    return this;
  }

  /** Removes a tab by id. */
  removeTab(id: string): boolean {
    return this.profiler.removeTab(id);
  }

  /** Activates a tab by id. */
  setActiveTab(id: string): void {
    this.profiler.setActiveTab(id);
  }

  /** Creates or retrieves a named parameter control group. */
  createParameters(name: string): List {
    return this.parametersTab.createGroup(name);
  }

  /** Shows the inspector UI. */
  show(): void {
    this.profiler.show();
  }

  /** Hides the inspector UI. */
  hide(): void {
    this.profiler.hide();
  }

  /** Returns whether the inspector is visible. */
  getVisible(): boolean {
    return this.profiler.visible;
  }

  /** Sets inspector visibility. */
  setVisible(visible: boolean): void {
    if (visible) this.show();
    else this.hide();
  }

  /** Sets horizontal dock/widget alignment. */
  setHorizontalAlign(align: "left" | "right"): void {
    this.profiler.setHorizontalAlign(align);
  }

  /** Sets vertical dock/widget alignment. */
  setVerticalAlign(align: "top" | "bottom"): void {
    this.profiler.setVerticalAlign(align);
  }

  /** Returns whether the inspector panel is oriented vertically. */
  isVertical(): boolean {
    return this.profiler.isVertical();
  }

  /** Returns the current panel size in pixels. */
  getSize(): { width: number; height: number } {
    return this.profiler.getSize();
  }

  /** Subscribes to activation state changes for a named inspector extension. */
  onExtension(name: string, callback: (active: boolean) => void): void {
    const list = this.extensionCallbacks.get(name) ?? [];
    list.push(callback);
    this.extensionCallbacks.set(name, list);
    const saved = this.settingsTab.activeExtensions.get(name);
    if (saved !== undefined) callback(saved);
  }

  /** Activates or deactivates a named inspector extension. */
  setActiveExtension(name: string, active: boolean): void {
    this.settingsTab.setActiveExtension(name, active);
    for (const cb of this.extensionCallbacks.get(name) ?? []) cb(active);
  }

  /** Records a frame delta in milliseconds and updates FPS metrics. */
  resolveFrame(deltaMs = 16.6667): void {
    const clamped = deltaMs > 0 ? deltaMs : 16.6667;
    this.timelineTab.setFrameDelta(clamped);
    this.deltaHistory.push(clamped);
    if (this.deltaHistory.length > 60) this.deltaHistory.shift();
    this.performanceTab.resolveStats({
      fps: 1000 / this.getAverageDeltaTime(),
    });
  }

  /** Returns the rolling average frame delta in milliseconds. */
  getAverageDeltaTime(): number {
    if (this.deltaHistory.length === 0) return 0;
    let sum = 0;
    for (const dt of this.deltaHistory) sum += dt;
    return sum / this.deltaHistory.length;
  }

  /** Records render/frame stats into the performance tab and stats snapshot. */
  resolveStats(stats: Record<string, unknown>): void {
    this.lastStats = { ...stats };
    this.performanceTab.resolveStats(stats);
  }

  /** Returns the most recently resolved frame stats object. */
  getStatsData(): Record<string, unknown> {
    return { ...this.lastStats };
  }

  /** Logs a message into the console tab. */
  resolveConsole(level: "info" | "warn" | "error", message: string): void {
    this.consoleTab.addMessage(level, message);
  }

  /** Logs a message into the console tab at most once per `(level, message)` pair. */
  resolveConsoleOnce(level: "info" | "warn" | "error", message: string): void {
    const key = `${level}:${message}`;
    if (this.consoleOnceKeys.has(key)) return;
    this.consoleOnceKeys.add(key);
    this.consoleTab.addMessage(level, message);
  }

  /** Returns all inspectable nodes registered in the viewer tab. */
  getNodes(): string[] {
    return [...this.viewerTab.nodes.keys()];
  }

  /** Refreshes all tabs during a periodic inspector update cycle. */
  updateCycle(): void {
    this.memoryTab.updateGraph();
    this.memoryTab.updateText();
    this.performanceTab.updateGraph();
    this.performanceTab.updateText();
    this.updateTabs();
  }

  /** Calls `update()` on every registered inspector tab. */
  updateTabs(): void {
    for (const tab of this.profiler.tabs.values()) tab.update();
  }

  /** Disposes all tabs, listeners, and the profiler shell. */
  dispose(): void {
    this.profiler.dispose();
    this.extensionCallbacks.clear();
    this.consoleOnceKeys.clear();
    this.deltaHistory.length = 0;
    this.renderer = null;
  }
}
