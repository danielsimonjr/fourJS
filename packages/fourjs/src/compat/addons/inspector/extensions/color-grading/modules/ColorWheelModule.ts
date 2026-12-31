import { Module } from "./Module.js";

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Lift, gamma, gain, or offset RGB+master color wheel grading module. */
export class ColorWheelModule extends Module {
  readonly mode: "lift" | "gamma" | "gain" | "offset";

  constructor(
    initial: {
      mode?: "lift" | "gamma" | "gain" | "offset";
      red?: number;
      green?: number;
      blue?: number;
      master?: number;
    } = {},
  ) {
    const mode = initial.mode ?? "lift";
    super(
      mode,
      mode[0]!.toUpperCase() + mode.slice(1),
      { red: 0, green: 0, blue: 0, master: 0 },
      {
        ...(initial.red !== undefined && { red: initial.red }),
        ...(initial.green !== undefined && { green: initial.green }),
        ...(initial.blue !== undefined && { blue: initial.blue }),
        ...(initial.master !== undefined && { master: initial.master }),
      },
    );
    this.mode = mode;
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const master = Number(this.params.master ?? 0);
    const weights: [number, number, number] = [
      Number(this.params.red ?? 0) + master,
      Number(this.params.green ?? 0) + master,
      Number(this.params.blue ?? 0) + master,
    ];
    const out: [number, number, number] = [rgb[0], rgb[1], rgb[2]];
    for (let i = 0; i < 3; i++) {
      const w = weights[i]!;
      if (this.mode === "lift") out[i] += w * (1 - clamp01(out[i]!));
      else if (this.mode === "gamma")
        out[i] = out[i]! > 0 ? out[i]! ** (2 ** -w) : out[i]!;
      else if (this.mode === "gain") out[i] *= Math.max(0, 1 + w);
      else out[i] += w;
    }
    return out;
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
