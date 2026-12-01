import type { ParameterElement } from "./inspector-parameters.js";

interface Plot {
  strokeStyle: string;
  clearRect(x: number, y: number, width: number, height: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
}

/** A labelled canvas for the 512-sample history retained by resource and timing inspectors. */
export class InspectorHistory {
  readonly canvas: ParameterElement;
  readonly #context: Plot | null;
  readonly #series: number[][];
  constructor(
    host: ParameterElement,
    label: string,
    private readonly colors: readonly string[],
  ) {
    const canvas = host.ownerDocument.createElement(
      "canvas",
    ) as ParameterElement & { getContext?(kind: "2d"): Plot | null };
    canvas.setAttribute("width", "320");
    canvas.setAttribute("height", "80");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    this.canvas = canvas;
    this.#context = canvas.getContext?.("2d") ?? null;
    this.#series = colors.map(() => []);
  }
  values(series: number): readonly number[] {
    return this.#series[series];
  }
  add(...values: number[]): void {
    this.#series.forEach((series, i) => {
      series.push(values[i]);
      if (series.length > 512) series.shift();
    });
    const plot = this.#context;
    if (!plot) return;
    const max = Math.max(1, ...this.#series.map((s) => Math.max(...s)));
    plot.clearRect(0, 0, 320, 80);
    this.#series.forEach((series, i) => {
      plot.strokeStyle = this.colors[i];
      plot.beginPath();
      series.forEach((value, j) => {
        const x = 319 - ((series.length - 1 - j) * 319) / 511,
          y = 79 - (value / max) * 78;
        if (j === 0) plot.moveTo(x, y);
        else plot.lineTo(x, y);
      });
      plot.stroke();
    });
  }
  clear(): void {
    for (const series of this.#series) series.length = 0;
  }
}
