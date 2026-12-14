import { Panel, type PanelOptions } from "./panel.js";
import { fractionOf, requireFinite } from "./numbers.js";

/** Fixed measurement range and dial limits, measured in radians from +X. */
export interface GaugeOptions extends PanelOptions {
  min?: number;
  max?: number;
  value?: number;
  startAngle?: number;
  endAngle?: number;
}

/** Read-only instrumentation dial. A skin draws its needle at angle in the Y-up plane. */
export class Gauge extends Panel {
  readonly min: number;
  readonly max: number;
  readonly startAngle: number;
  readonly endAngle: number;
  #value: number;
  constructor(options: GaugeOptions = {}) {
    super(options);
    this.min = requireFinite("Gauge", "min", options.min ?? 0);
    this.max = requireFinite("Gauge", "max", options.max ?? 1);
    this.startAngle = requireFinite(
      "Gauge",
      "startAngle",
      options.startAngle ?? Math.PI,
    );
    this.endAngle = requireFinite("Gauge", "endAngle", options.endAngle ?? 0);
    if (
      !(this.min < this.max) ||
      !Number.isFinite(this.max - this.min) ||
      !Number.isFinite(this.endAngle - this.startAngle)
    )
      throw new RangeError(
        "Gauge requires an increasing measurement range and finite sweep",
      );
    if (options.interactive === undefined) this.interactive = false;
    this.#value = this.#clamp(options.value ?? this.min);
  }
  #clamp(value: number): number {
    return Math.max(
      this.min,
      Math.min(this.max, requireFinite("Gauge", "value", value)),
    );
  }
  /** Current measurement clamped to the display range. */
  get value(): number {
    return this.#value;
  }
  set value(next: number) {
    const previous = this.#value;
    const current = this.#clamp(next);
    if (previous === current) return;
    this.#value = current;
    this.notifyContentChange();
    this.emit("uivaluechange", { widget: this, previous, current });
  }
  /** Needle rotation in radians. Decreasing angles give a clockwise sweep. */
  get angle(): number {
    return (
      this.startAngle +
      fractionOf(this.#value, this.min, this.max) *
        (this.endAngle - this.startAngle)
    );
  }
}
