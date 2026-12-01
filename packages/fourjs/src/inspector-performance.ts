import type { FrameStats } from "@fourjs/diagnostics";
import type { ParameterElement } from "./inspector-parameters.js";
import { InspectorHistory } from "./inspector-history.js";

/** Measured durations in seconds for one render or compute submission, with optional nested work. */
export interface InspectorTimingPass {
  name: string;
  cpuSeconds: number;
  gpuSeconds?: number;
  children?: readonly InspectorTimingPass[];
}

/** A frame-rate graph and a hierarchical CPU/GPU timing table for application frames. */
export class PerformanceInspector {
  readonly #root: ParameterElement;
  readonly #table: ParameterElement;
  readonly #fps: ParameterElement;
  readonly #graph: InspectorHistory;
  readonly #body: ParameterElement;
  readonly #rows: {
    element: ParameterElement;
    label: ParameterElement;
    times: ParameterElement[];
  }[] = [];
  readonly #captured: InspectorTimingPass[] = [];
  #current = this.#captured;
  #disposed = false;
  constructor(
    host: ParameterElement,
    private readonly now = () => performance.now(),
  ) {
    const doc = host.ownerDocument;
    this.#root = doc.createElement("section");
    this.#root.setAttribute("aria-label", "Frame performance");
    this.#graph = new InspectorHistory(host, "FPS, CPU and GPU load", [
      "#39769c",
      "#be7800",
      "#198342",
    ]);
    this.#fps = doc.createElement("output");
    this.#table = doc.createElement("table");
    const header = doc.createElement("tr");
    for (const title of ["Pass", "CPU (ms)", "GPU (ms)", "Total (ms)"]) {
      const cell = doc.createElement("th");
      cell.setAttribute("scope", "col");
      cell.textContent = title;
      header.append(cell);
    }
    this.#body = doc.createElement("tbody");
    this.#table.append(header, this.#body);
    this.#root.append(this.#fps, this.#graph.canvas, this.#table);
    host.append(this.#root);
  }
  /** The plotted FPS or workload series, oldest sample first. */
  history(metric: "fps" | "cpu" | "gpu"): readonly number[] {
    return this.#graph.values(metric === "fps" ? 0 : metric === "cpu" ? 1 : 2);
  }

  /** Times a synchronous render or compute submission. Nested calls retain their parent. */
  measure<T>(name: string, submit: () => T): T {
    if (this.#disposed) throw new Error("Performance inspector is disposed.");
    const parent = this.#current,
      children: InspectorTimingPass[] = [];
    const start = this.now(),
      pass = { name, cpuSeconds: 0, children };
    parent.push(pass);
    this.#current = children;
    try {
      return submit();
    } finally {
      this.#current = parent;
      pass.cpuSeconds = (this.now() - start) / 1000;
    }
  }
  /** Refreshes measured frame and optional pass timings. The elapsed time and duration fields use seconds. */
  sample(
    stats: Pick<FrameStats, "cpuFrameTime" | "gpuFrameTime">,
    elapsedSeconds: number,
    passes: readonly InspectorTimingPass[] = [],
  ): void {
    if (this.#disposed) throw new Error("Performance inspector is disposed.");
    if (
      !Number.isFinite(elapsedSeconds) ||
      elapsedSeconds <= 0 ||
      !Number.isFinite(1 / elapsedSeconds)
    )
      throw new RangeError("Frame interval must be finite and positive.");
    if (this.#current !== this.#captured)
      throw new Error("Submit the frame after its measured passes finish.");
    const fps = 1 / elapsedSeconds,
      cpu = duration(stats.cpuFrameTime),
      gpu = duration(stats.gpuFrameTime);
    this.#fps.textContent = fps.toFixed() + " FPS";
    const workload = (time: number | null) =>
      Math.min((time ?? 0) * fps, 1) * fps;
    this.#graph.add(fps, workload(cpu), workload(gpu));
    let rowIndex = 0;
    const budget = gpu === null ? null : Math.min(gpu, elapsedSeconds);
    this.#row(rowIndex++, "Frame", cpu, budget, 0);
    const append = (
      pass: InspectorTimingPass,
      parent: number | null,
      depth: number,
    ) => {
      const measured = duration(pass.gpuSeconds);
      const gpu =
        measured === null || parent === null
          ? null
          : Math.min(measured, parent);
      this.#row(rowIndex++, pass.name, duration(pass.cpuSeconds), gpu, depth);
      for (const child of pass.children ?? [])
        append(child, measured === null ? parent : gpu, depth + 1);
    };
    for (const pass of this.#captured) append(pass, budget, 1);
    for (const pass of passes) append(pass, budget, 1);
    this.#captured.length = 0;
    while (this.#rows.length > rowIndex) this.#rows.pop()!.element.remove();
  }
  #row(
    index: number,
    name: string,
    cpu: number | null,
    gpu: number | null,
    depth: number,
  ) {
    let row = this.#rows[index];
    if (!row) {
      const doc = this.#table.ownerDocument,
        element = doc.createElement("tr"),
        label = doc.createElement("th");
      label.setAttribute("scope", "row");
      const times = ["cpu", "gpu", "total"].map(() => doc.createElement("td"));
      element.append(label, ...times);
      this.#body.append(element);
      row = { element, label, times };
      this.#rows.push(row);
    }
    row.label.setAttribute("style", "padding-inline-start:" + depth + "em");
    row.label.textContent = name;
    const total = cpu === null && gpu === null ? null : (cpu ?? 0) + (gpu ?? 0);
    for (const [i, value] of [cpu, gpu, total].entries()) {
      const text = value === null ? "—" : (value * 1000).toFixed(2);
      if (row.times[i].textContent !== text) row.times[i].textContent = text;
    }
  }
  /** Disconnects the panel and releases its graph history. */
  dispose(): void {
    this.#disposed = true;
    this.#graph.clear();
    this.#captured.length = 0;
    this.#rows.length = 0;
    this.#root.remove();
  }
}
function duration(seconds: number | undefined): number | null {
  return seconds !== undefined && Number.isFinite(seconds) && seconds >= 0
    ? seconds
    : null;
}
