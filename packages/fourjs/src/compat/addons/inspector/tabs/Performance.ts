import { Graph, type GraphLine } from "../ui/Graph.js";
import { Tab } from "../ui/Tab.js";
import { createValueSpan } from "../ui/utils.js";

/** Frame performance statistics payload accepted by {@link Performance.resolveStats}. */
export interface PerformanceStatsInput {
  readonly fps?: number;
  readonly cpuMs?: number;
  readonly gpuMs?: number;
  /** `app.stats.cpuFrameTime`, in seconds; used when `cpuMs` is absent. */
  readonly cpuFrameTime?: number;
  /** `app.stats.gpuFrameTime`, in seconds; used when `gpuMs` is absent. */
  readonly gpuFrameTime?: number;
  readonly drawCalls?: number;
  readonly triangles?: number;
}

/** Frame-rate and CPU/GPU timing inspector tab with unused-resource tracking. */
export class Performance extends Tab {
  readonly graph: Graph;
  readonly notInUse = new Set<string>();
  fps = 0;
  cpuMs = 0;
  gpuMs = 0;
  drawCalls = 0;
  triangles = 0;
  summaryText = "";
  private readonly summaryElement = createValueSpan("");
  private readonly fpsLine: GraphLine;
  private readonly cpuLine: GraphLine;

  constructor() {
    super({ id: "performance", name: "Performance", isBuiltin: true });
    this.graph = new Graph();
    this.domElement.textContent = "";
    this.domElement.appendChild(this.graph.domElement);
    this.domElement.appendChild(this.summaryElement);
    this.fpsLine = this.graph.addLine("fps", "#39769c");
    this.cpuLine = this.graph.addLine("cpuMs", "#be7800");
  }

  /** Records the latest frame timing and draw statistics. */
  resolveStats(stats: PerformanceStatsInput): void {
    if (typeof stats.fps === "number") this.fps = stats.fps;
    if (typeof stats.cpuMs === "number") this.cpuMs = stats.cpuMs;
    else if (Number.isFinite(stats.cpuFrameTime))
      this.cpuMs = stats.cpuFrameTime! * 1000;
    if (typeof stats.gpuMs === "number") this.gpuMs = stats.gpuMs;
    else if (Number.isFinite(stats.gpuFrameTime))
      this.gpuMs = stats.gpuFrameTime! * 1000;
    if (typeof stats.drawCalls === "number") this.drawCalls = stats.drawCalls;
    if (typeof stats.triangles === "number") this.triangles = stats.triangles;
  }

  /** Flags a named resource or shader pass as currently unused. */
  addNotInUse(label: string): void {
    this.notInUse.add(label);
  }

  /** Refreshes the unused-resource diagnostic summary. */
  updateNotInUse(): number {
    return this.notInUse.size;
  }

  /** Appends the latest FPS and CPU frame-time samples into the rolling graph. */
  updateGraph(): void {
    this.graph.addPoint(this.fpsLine, this.fps);
    this.graph.addPoint(this.cpuLine, this.cpuMs);
    this.graph.update();
  }

  /** Refreshes the formatted FPS/CPU/GPU summary text. */
  updateText(): string {
    this.summaryText = `${this.fps.toFixed(1)} FPS | CPU ${this.cpuMs.toFixed(2)} ms | GPU ${this.gpuMs.toFixed(2)} ms`;
    this.summaryElement.textContent = this.summaryText;
    return this.summaryText;
  }
}
