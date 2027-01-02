import { createInspectorElement, type InspectorCanvas } from "./utils.js";

/** Time-series channel recorded inside {@link Graph}. */
export interface GraphLine {
  readonly name: string;
  readonly color: string;
  readonly points: number[];
}

/** Rolling time-series line graph backing inspector performance and memory charts. */
export class Graph {
  readonly domElement: InspectorCanvas;
  readonly lines: GraphLine[] = [];
  width = 240;
  height = 80;
  maxSamples = 512;
  maxValue = 1;

  constructor(width = 240, height = 80) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.domElement = createInspectorElement("canvas", "inspector-graph");
    this.domElement.width = this.width;
    this.domElement.height = this.height;
  }

  /** Registers a new named color series and returns it. */
  addLine(name: string, color = "#39769c"): GraphLine {
    const line: GraphLine = { name, color, points: [] };
    this.lines.push(line);
    return line;
  }

  /** Appends a sample to a registered series, keeping the most recent {@link Graph.maxSamples} points. */
  addPoint(line: GraphLine, value: number): void {
    const v = Number.isFinite(value) ? value : 0;
    line.points.push(v);
    if (line.points.length > this.maxSamples) line.points.shift();
    if (v > this.maxValue) this.maxValue = v;
  }

  /** Resizes the graph surface dimensions. */
  resize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.domElement.width = this.width;
    this.domElement.height = this.height;
    this.draw();
    return this;
  }

  /** Recomputes the vertical scale limit from current sample history. */
  resetLimit(): void {
    let peak = 1;
    for (const line of this.lines) {
      for (const p of line.points) if (p > peak) peak = p;
    }
    this.maxValue = peak;
  }

  /** Draws the available history and updates the canvas text fallback. */
  draw(): void {
    this.domElement.textContent = this.lines
      .map((l) => `${l.name}:${(l.points.at(-1) ?? 0).toFixed(2)}`)
      .join(" ");
    const ctx = this.domElement.getContext?.("2d");
    if (!ctx) return;
    const sampleCount = Math.max(
      2,
      ...this.lines.map((line) => line.points.length),
    );
    const step = this.width / (sampleCount - 1);
    ctx.clearRect(0, 0, this.width, this.height);
    for (const line of this.lines) {
      if (line.points.length === 0) continue;
      const offset = sampleCount - line.points.length;
      ctx.beginPath();
      ctx.strokeStyle = line.color;
      line.points.forEach((value, index) => {
        const x = (offset + index) * step;
        const y = this.height * (1 - Math.max(0, value) / this.maxValue);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (line.points.length === 1)
        ctx.lineTo(
          this.width - 1,
          this.height * (1 - Math.max(0, line.points[0]) / this.maxValue),
        );
      ctx.stroke();
    }
  }

  /** Refreshes the graph display. */
  update(): void {
    this.draw();
  }

  /** Clears recorded series data. */
  dispose(): void {
    this.lines.length = 0;
    this.draw();
  }
}
