interface WheelCanvasLike {
  width: number;
  height: number;
  className: string;
  getContext(kind: "2d"): {
    clearRect(x: number, y: number, w: number, h: number): void;
    beginPath(): void;
    arc(x: number, y: number, r: number, start: number, end: number): void;
    stroke(): void;
    fill(): void;
    fillStyle: string;
    strokeStyle: string;
    lineWidth: number;
  } | null;
}

interface WheelDocumentLike {
  createElement(tag: string): unknown;
}

/** Configuration options for {@link ColorWheel}. */
export interface ColorWheelOptions {
  label?: string;
  size?: number;
  document?: WheelDocumentLike;
  onChange?: (values: {
    r: number;
    g: number;
    b: number;
    master: number;
  }) => void;
}

const clampWheel = (v: number): number => Math.max(-1, Math.min(1, v));

/** Interactive RGB/master color wheel widget for inspector color grading. */
export class ColorWheel {
  readonly label: string;
  readonly size: number;
  readonly values = { r: 0, g: 0, b: 0, master: 0 };
  readonly domElement: WheelCanvasLike | null;
  onChange: ColorWheelOptions["onChange"];

  constructor(options: ColorWheelOptions = {}) {
    this.label = options.label ?? "Color Wheel";
    this.size = options.size ?? 110;
    this.onChange = options.onChange;
    const globalDoc = (globalThis as { document?: WheelDocumentLike }).document;
    const doc = options.document ?? globalDoc ?? null;
    if (doc) {
      const canvas = doc.createElement("canvas") as WheelCanvasLike;
      canvas.width = this.size;
      canvas.height = this.size;
      canvas.className = "lut3d-wheel";
      this.domElement = canvas;
    } else {
      this.domElement = null;
    }
    this.draw();
  }

  /** Sets the RGB and optional master wheel offsets and notifies listeners. */
  setValues(
    r: number,
    g: number,
    b: number,
    master = this.values.master,
  ): void {
    this.values.r = clampWheel(r);
    this.values.g = clampWheel(g);
    this.values.b = clampWheel(b);
    this.values.master = clampWheel(master);
    this.draw();
    this.onChange?.({ ...this.values });
  }

  /** Redraws the color wheel disc and current handle position onto its canvas. */
  draw(): void {
    const ctx = this.domElement?.getContext("2d");
    if (!ctx) return;
    const half = this.size / 2;
    const radius = Math.max(4, half - 6);
    ctx.clearRect(0, 0, this.size, this.size);
    ctx.beginPath();
    ctx.arc(half, half, radius, 0, Math.PI * 2);
    ctx.fillStyle = "#171a20";
    ctx.fill();
    ctx.strokeStyle = "#48515b";
    ctx.lineWidth = 2;
    ctx.stroke();

    const x = clampWheel(
      2 * (this.values.r - (this.values.g + this.values.b) / 2),
    );
    const y = clampWheel(Math.sqrt(3) * (this.values.g - this.values.b));
    ctx.beginPath();
    ctx.arc(
      half + x * (radius - 6),
      half + y * (radius - 6),
      5,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#00aaff";
    ctx.stroke();
  }
}
