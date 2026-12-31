import {
  groupTimelineCalls,
  type TimelineCall,
  type TimelineFrame,
} from "../../../../inspector-timeline.js";
import { Tab } from "../ui/Tab.js";
import { createValueSpan, type InspectorElementLike } from "../ui/utils.js";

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

  constructor() {
    super({ id: "timeline", name: "Timeline", isBuiltin: true });
    this.headerElement = createValueSpan("Timeline");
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
    this.renderer = renderer;
  }

  /** Begins recording renderer timeline frames. */
  startRecording(): void {
    this.recording = true;
  }

  /** Stops recording renderer timeline frames. */
  stopRecording(): void {
    this.recording = false;
  }

  /** Toggles timeline recording on or off. */
  toggleRecording(): boolean {
    this.recording = !this.recording;
    return this.recording;
  }

  /** Clears recorded frames and visible blocks. */
  clear(): void {
    this.frames.length = 0;
    this.clearActiveBlocks();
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
    if (index < 0 || index >= this.frames.length) {
      this.selectedFrameIndex = -1;
      return null;
    }
    this.selectedFrameIndex = index;
    return this.frames[index] ?? null;
  }

  /** Updates frame scrub slider text. */
  renderSlider(): void {
    this.headerElement.textContent = `Frame ${this.selectedFrameIndex + 1}/${this.frames.length}`;
  }

  /** Renders grouped calls for the selected frame via native `groupTimelineCalls`. */
  renderTimelineTrack(): void {
    const frame = this.frames[this.selectedFrameIndex];
    if (!frame) return;
    const groups = groupTimelineCalls(frame, "hierarchy");
    this.domElement.textContent = groups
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
    const calls = call.drawCalls ?? 0;
    return `${call.method ?? "call"} (${calls} draws)`;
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

  /** Activates or deactivates the timeline tab. */
  override setActive(active: boolean): void {
    super.setActive(active);
  }
}
