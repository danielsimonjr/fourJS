import {
  groupTimelineCalls,
  type TimelineCall,
  type TimelineFrame,
} from "../../../../inspector-timeline.js";
import { observeInspectorMethods } from "../../../../inspector-methods.js";
import type { RenderStatistics } from "@fourjs/render";
import { Tab } from "../ui/Tab.js";
import { createValueSpan, type InspectorElementLike } from "../ui/utils.js";

const OBSERVED_METHODS = [
  "render",
  "renderAsync",
  "renderEffect",
  "clear",
  "copy",
  "compute",
  "computeBatch",
] as const;

const METHOD_COLORS: Record<string, string> = {
  render: "#39769c",
  compute: "#198342",
  clear: "#be7800",
  copy: "#7c5295",
};

const TEXTURE_FILTERS: Record<number, string> = {
  1003: "NearestFilter",
  1004: "NearestMipmapNearestFilter",
  1005: "NearestMipmapLinearFilter",
  1006: "LinearFilter",
  1007: "LinearMipmapNearestFilter",
  1008: "LinearMipmapLinearFilter",
};

const TEXTURE_WRAPS: Record<number, string> = {
  1000: "RepeatWrapping",
  1001: "ClampToEdgeWrapping",
  1002: "MirroredRepeatWrapping",
};

/** Timeline block visual representation for one recorded renderer call. */
export interface TimelineBlock {
  readonly method: string;
  readonly color: string;
  readonly detail: string;
}

/** Frame timeline inspector tab backed by native `groupTimelineCalls`. */
export class Timeline extends Tab {
  readonly frames: TimelineFrame[] = [];
  readonly visibleBlocks: TimelineBlock[] = [];
  recording = false;
  selectedFrameIndex = -1;
  renderer: unknown = null;
  readonly headerElement: InspectorElementLike;
  private readonly trackElement = createValueSpan("");
  private disconnect: (() => void) | undefined;
  private calls: TimelineCall[] = [];
  private readonly pending = new Set<TimelineCall>();
  private readonly counterWindows = new WeakMap<
    object,
    { pending: number; revision: number }
  >();
  private depth = 0;
  private nextFrameId = 0;
  private frameDeltaMs = 0;
  private lastFrameTime = 0;

  constructor() {
    super({ id: "timeline", name: "Timeline", isBuiltin: true });
    this.headerElement = createValueSpan("Timeline");
    this.domElement.textContent = "";
    this.domElement.appendChild(this.headerElement);
    this.domElement.appendChild(this.trackElement);
  }

  /** Attaches the timeline tab to its owning inspector. */
  override init(inspector: unknown): void {
    super.init(inspector);
  }

  /** Builds or updates the timeline header element. */
  buildHeader(): InspectorElementLike {
    this.headerElement.textContent = `Timeline (${this.frames.length} frames)`;
    return this.headerElement;
  }

  /** Builds the timeline track and detail elements. */
  buildUI(): InspectorElementLike {
    this.buildHeader();
    return this.domElement;
  }

  /** Binds the inspected renderer reference. */
  setRenderer(renderer: unknown): void {
    if (this.renderer === renderer) return;
    this.update();
    this.discardPending();
    this.disconnect?.();
    this.disconnect = undefined;
    this.renderer = renderer;
    if (this.recording) this.connect();
  }

  /** Begins recording renderer timeline frames. */
  startRecording(): void {
    if (this.recording) return;
    this.connect();
    this.lastFrameTime = performance.now();
    this.recording = true;
  }

  /** Stops recording renderer timeline frames. */
  stopRecording(): void {
    this.update();
    this.discardPending();
    this.recording = false;
    this.disconnect?.();
    this.disconnect = undefined;
  }

  /** Toggles timeline recording on or off. */
  toggleRecording(): boolean {
    if (this.recording) this.stopRecording();
    else this.startRecording();
    return this.recording;
  }

  /** Supplies the measured elapsed time for the next recorded frame. */
  setFrameDelta(deltaMs: number): void {
    if (this.recording) this.frameDeltaMs = deltaMs;
  }

  private discardPending(): void {
    this.calls = this.calls.filter((call) => !this.pending.has(call));
    this.pending.clear();
  }

  private connect(): void {
    const renderer = this.renderer;
    if (!renderer || typeof renderer !== "object") return;
    const target = renderer as Partial<
      Record<(typeof OBSERVED_METHODS)[number], unknown>
    > & {
      statistics?: RenderStatistics | null;
    };
    const methods = OBSERVED_METHODS.filter(
      (name) => typeof target[name] === "function",
    );
    const counterWindow = this.counterWindows.get(target) ?? {
      pending: 0,
      revision: 0,
    };
    this.counterWindows.set(target, counterWindow);
    this.disconnect = observeInspectorMethods(
      target,
      methods,
      (method, run) => {
        const revision = counterWindow.revision;
        if (counterWindow.pending > 0) counterWindow.revision++;
        const stats = target.statistics;
        const before = stats && {
          drawCalls: stats.drawCalls,
          triangles: stats.triangles,
          instances: stats.instances,
        };
        const call = {
          method,
          depth: this.depth,
          drawCalls: null as number | null,
          triangles: null as number | null,
          instances: null as number | null,
        };
        const index = this.calls.push(call) - 1;
        const record = () => {
          const after = target.statistics;
          if (!after || !before) return;
          call.drawCalls = after.drawCalls - before.drawCalls;
          call.triangles = after.triangles - before.triangles;
          call.instances = after.instances - before.instances;
        };
        this.depth++;
        try {
          const result = run();
          if (
            typeof (result as Partial<PromiseLike<unknown>> | undefined)
              ?.then === "function"
          ) {
            // A nested call can start an asynchronous interval before run returns.
            if (
              counterWindow.pending > 0 &&
              revision === counterWindow.revision
            )
              counterWindow.revision++;
            counterWindow.pending++;
            this.pending.add(call);
            const finish = () => {
              counterWindow.pending--;
              return this.pending.delete(call);
            };
            return Promise.resolve(result).then(
              (value) => {
                if (finish() && revision === counterWindow.revision) record();
                return value;
              },
              (error: unknown) => {
                if (finish())
                  this.calls = this.calls.filter((entry) => entry !== call);
                throw error;
              },
            );
          }
          record();
          return result;
        } catch (error) {
          for (const discarded of this.calls.splice(index))
            this.pending.delete(discarded);
          throw error;
        } finally {
          this.depth--;
        }
      },
    );
  }

  /** Appends renderer calls collected during the current update cycle. */
  override update(): void {
    if (!this.recording || this.depth > 0) return;
    const now = performance.now();
    const elapsed = this.frameDeltaMs || now - this.lastFrameTime;
    this.frameDeltaMs = 0;
    this.lastFrameTime = now;
    const calls = this.calls.filter((call) => !this.pending.has(call));
    if (calls.length === 0) return;
    const followLatest =
      this.selectedFrameIndex < 0 ||
      this.selectedFrameIndex === this.frames.length - 1;
    this.frames.push({
      id: ++this.nextFrameId,
      fps: elapsed > 0 ? 1000 / elapsed : 0,
      calls,
    });
    this.calls = this.calls.filter((call) => this.pending.has(call));
    if (this.frames.length > 500) {
      this.frames.shift();
      this.selectedFrameIndex = Math.max(0, this.selectedFrameIndex - 1);
    }
    if (followLatest) this.selectFrame(this.frames.length - 1);
    this.buildHeader();
    this.renderTimelineTrack();
  }

  /** Clears recorded frames and visible blocks. */
  clear(): void {
    this.frames.length = 0;
    this.calls = [];
    this.pending.clear();
    this.frameDeltaMs = 0;
    this.clearActiveBlocks();
    this.trackElement.textContent = "";
    this.buildHeader();
    this.selectedFrameIndex = -1;
  }

  /** Clears visible timeline call blocks. */
  clearActiveBlocks(): void {
    this.visibleBlocks.length = 0;
  }

  /** Creates a visual timeline block descriptor from a recorded call. */
  createBlock(call: TimelineCall): TimelineBlock {
    const block: TimelineBlock = {
      method: call.method,
      color: this.getColorForMethod(call.method),
      detail: this.getCallDetail(call),
    };
    this.visibleBlocks.push(block);
    return block;
  }

  /** Selects a captured frame by index. */
  selectFrame(index: number): TimelineFrame | null {
    if (!Number.isInteger(index) || index < 0 || index >= this.frames.length) {
      this.selectedFrameIndex = -1;
      return null;
    }
    this.selectedFrameIndex = index;
    return this.frames[index];
  }

  /** Updates frame scrub slider text. */
  renderSlider(): void {
    this.headerElement.textContent = `Frame ${this.selectedFrameIndex + 1}/${this.frames.length}`;
  }

  /** Renders grouped calls for the selected frame via native `groupTimelineCalls`. */
  renderTimelineTrack(): void {
    const frame = this.frames[this.selectedFrameIndex];
    if (!frame) {
      this.trackElement.textContent = "";
      return;
    }
    const groups = groupTimelineCalls(frame, "hierarchy");
    this.trackElement.textContent = groups
      .map((g) => `${g.method}x${g.count}`)
      .join(", ");
  }

  /** Refreshes visible timeline blocks. */
  updateVisibleBlocks(): number {
    return this.visibleBlocks.length;
  }

  /** Returns a display color for a renderer call method name. */
  getColorForMethod(method: string): string {
    const key = Object.keys(METHOD_COLORS).find((k) =>
      method.toLowerCase().includes(k),
    );
    return key ? METHOD_COLORS[key] : "#607d8b";
  }

  /** Formats a concise single-call summary string. */
  getCallDetail(call: { method?: string; drawCalls?: number | null }): string {
    const draws =
      call.drawCalls == null
        ? "draw count unavailable"
        : `${call.drawCalls} draws`;
    return `${call.method ?? "call"} (${draws})`;
  }

  /** Formats a structured call/frame detail object as JSON. */
  formatDetails(details: Record<string, unknown>): string {
    return JSON.stringify(details, null, 2);
  }

  /** Formats render-target dimensions and sample info. */
  getRenderTargetDetails(target: {
    width?: number;
    height?: number;
    samples?: number;
  }): string {
    return `${target.width ?? 0}x${target.height ?? 0} (${target.samples ?? 0}x MSAA)`;
  }

  /** Maps a Three.js texture filter enum constant to its human-readable name. */
  getTextureFilterName(filter: number): string {
    return TEXTURE_FILTERS[filter] ?? `Filter(${filter})`;
  }

  /** Returns a readable display label for a texture object. */
  getTextureName(texture: { name?: string; uuid?: string } | null): string {
    if (!texture) return "none";
    return texture.name || texture.uuid || "Texture";
  }

  /** Maps a Three.js texture wrap enum constant to its human-readable name. */
  getTextureWrapName(wrap: number): string {
    return TEXTURE_WRAPS[wrap] ?? `Wrap(${wrap})`;
  }

  /** Extracts indirect draw triangle counts from call metadata. */
  resolveIndirectTriangles(call: { triangles?: number | null }): number {
    return typeof call.triangles === "number" && Number.isFinite(call.triangles)
      ? call.triangles
      : 0;
  }

  /** Exports all captured frames as a serializable JSON string. */
  exportData(): string {
    return JSON.stringify({ frames: this.frames });
  }

  /** Stops recording and releases captured frames and the renderer. */
  override dispose(): void {
    this.stopRecording();
    this.clear();
    this.renderer = null;
    super.dispose();
  }

  /** Activates or deactivates the timeline tab. */
  override setActive(active: boolean): void {
    super.setActive(active);
  }
}
