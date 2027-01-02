import type {
  TimelineCall,
  TimelineFrame,
} from "../../../inspector-timeline.js";

/** Recorded pass entry tracked inside {@link RendererInspector}. */
export interface InspectedPassEntry {
  readonly kind: "render" | "compute";
  readonly name: string;
  durationMs: number;
}

/**
 * Low-level renderer frame & pass profiler recording render/compute calls,
 * timestamps, and rolling frame history.
 */
export class RendererInspector {
  readonly frames: TimelineFrame[] = [];
  readonly timestamps = new Map<string, number>();
  private activeCalls: TimelineCall[] = [];
  private readonly activePasses: InspectedPassEntry[] = [];
  private primaryPass: InspectedPassEntry | null = null;
  private currentFrameId = 0;
  private fps = 60;
  private readonly passesByName = new Map<string, InspectedPassEntry[]>();
  renderer: unknown = null;

  /** Returns `true` when renderer inspection hooks can record frames. */
  isAvailable(): boolean {
    return true;
  }

  /** Attaches a renderer instance to inspect. */
  inspect(renderer: unknown): void {
    this.renderer = renderer;
  }

  /** Begins a new frame recording scope. */
  begin(): void {
    this.currentFrameId += 1;
    this.fps = 60;
    this.passesByName.clear();
    this.activeCalls = [];
    this.activePasses.length = 0;
    this.primaryPass = null;
  }

  /** Marks the start of a render pass. */
  beginRender(name = "render"): void {
    this.activeCalls.push({
      method: `beginRender:${name}`,
      depth: this.activePasses.length,
      drawCalls: 0,
      triangles: 0,
      instances: 0,
    });
    this.beginPass("render", name);
  }

  /** Marks the completion of a render pass. */
  finishRender(name = "render"): void {
    this.activePasses.pop();
    this.activeCalls.push({
      method: `finishRender:${name}`,
      depth: this.activePasses.length,
      drawCalls: null,
      triangles: null,
      instances: null,
    });
  }

  /** Marks the start of a compute dispatch pass. */
  beginCompute(name = "compute"): void {
    this.activeCalls.push({
      method: `beginCompute:${name}`,
      depth: this.activePasses.length,
      drawCalls: 0,
      triangles: 0,
      instances: 0,
    });
    this.beginPass("compute", name);
  }

  /** Marks the completion of a compute dispatch pass. */
  finishCompute(name = "compute"): void {
    this.activePasses.pop();
    this.activeCalls.push({
      method: `finishCompute:${name}`,
      depth: this.activePasses.length,
      drawCalls: null,
      triangles: null,
      instances: null,
    });
  }

  private beginPass(kind: InspectedPassEntry["kind"], name: string): void {
    const entry = { kind, name, durationMs: 0 };
    const passes = this.passesByName.get(name);
    if (passes) passes.push(entry);
    else this.passesByName.set(name, [entry]);
    this.primaryPass ??= entry;
    this.activePasses.push(entry);
  }

  /** Completes the active frame and appends it to {@link RendererInspector.frames}. */
  finish(): TimelineFrame {
    const frame: TimelineFrame = {
      id: this.currentFrameId,
      fps: this.fps,
      calls: [...this.activeCalls],
    };
    return this.addFrame(frame);
  }

  /** Appends a captured frame to the rolling buffer (capped at 500 frames). */
  addFrame(frame: TimelineFrame): TimelineFrame {
    this.frames.push(frame);
    if (this.frames.length > 500) this.frames.shift();
    return frame;
  }

  /** Returns the captured frame at `index`, or `undefined`. */
  getFrame(index: number): TimelineFrame | undefined {
    return this.frames[index];
  }

  /** Looks up a captured frame by its numeric id, or `undefined`. */
  getFrameById(id: number): TimelineFrame | undefined {
    return this.frames.find((f) => f.id === id);
  }

  /** Returns the enclosing parent pass when nested, or `null` at top level. */
  getParent(): InspectedPassEntry | null {
    return this.activePasses.at(-2) ?? null;
  }

  /** Returns the primary (first) pass of the active frame, or `null`. */
  getPrimaryPass(): InspectedPassEntry | null {
    return this.primaryPass;
  }

  /** Resolves frame elapsed timing in milliseconds. */
  resolveFrame(deltaMs = 16.6667): number {
    this.fps = Number.isFinite(deltaMs) && deltaMs > 0 ? 1000 / deltaMs : 0;
    return this.fps;
  }

  /** Records a named GPU/CPU timestamp measurement in milliseconds. */
  resolveTimestamp(name: string, durationMs: number): void {
    this.timestamps.set(name, durationMs);
    const pass = [...this.activePasses]
      .reverse()
      .find((entry) => entry.name === name);
    const measured = pass ?? this.passesByName.get(name)?.at(-1);
    if (measured) measured.durationMs = durationMs;
  }

  /** Hook notifying tabs after frame inspection completes. */
  updateTabs(): void {
    // Subclasses or host inspectors refresh views when attached.
  }

  /** Clears recorded frame and timestamp state. */
  dispose(): void {
    this.frames.length = 0;
    this.timestamps.clear();
    this.passesByName.clear();
    this.activeCalls = [];
    this.activePasses.length = 0;
    this.primaryPass = null;
    this.renderer = null;
  }
}
