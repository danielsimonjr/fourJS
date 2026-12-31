import { createValueSpan, type InspectorElementLike } from "./utils.js";

/** Time-series channel recorded inside {@link Graph}. */
export interface GraphLine {
  readonly name: string;
  readonly color: string;
  readonly points: number[];
}

/** Rolling time-series line graph backing inspector performance and memory charts. */
export class Graph {
  readonly domElement: InspectorElementLike;
  readonly lines: GraphLine[] = [];
  width = 240;
  height = 80;
  maxSamples = 512;
  maxValue = 1;

  constructor(width = 240, height = 80) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.domElement = createValueSpan("");
    this.domElement.className = "inspector-graph";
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

  /** Renders the latest series snapshot into the graph element summary. */
  draw(): void {
    this.domElement.textContent = this.lines
      .map((l) => `${l.name}:${(l.points.at(-1) ?? 0).toFixed(2)}`)
      .join(" ");
  }

  /** Refreshes the graph display. */
  update(): void {
    this.draw();
  }

  /** Clears recorded series data. */
  dispose(): void {
    this.lines.length = 0;
  }
}
