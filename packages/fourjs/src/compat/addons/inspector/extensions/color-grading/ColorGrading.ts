import { LUT3DStyle } from "./LUT3DStyle.js";
import { generate3DLUTData as buildLUTData } from "./LUTMath.js";
import { Module, type ModuleJSON } from "./modules/Module.js";
import { WhiteBalanceModule } from "./modules/WhiteBalanceModule.js";
import { ExposureModule } from "./modules/ExposureModule.js";
import { ContrastModule } from "./modules/ContrastModule.js";
import { ColorWheelModule } from "./modules/ColorWheelModule.js";
import { CurvesModule } from "./modules/CurvesModule.js";
import { SaturationModule } from "./modules/SaturationModule.js";
import { VibranceModule } from "./modules/VibranceModule.js";

/** Serialized JSON payload for {@link ColorGrading} state and modules. */
export interface ColorGradingSerializedState {
  active: boolean;
  lutSize: number;
  modules: ModuleJSON[];
}

/** Modular 3D LUT color grading extension compatible with Three.js r187 Inspector. */
export class ColorGrading {
  readonly name = "Color Grading";
  inspector: unknown = null;
  active = false;
  lutSize = 16;
  modules: Module[];
  lutData: Float32Array;

  constructor(modules?: Module[]) {
    this.modules = modules ?? [
      new WhiteBalanceModule(),
      new ExposureModule(),
      new ContrastModule(),
      new ColorWheelModule({ mode: "lift" }),
      new ColorWheelModule({ mode: "gamma" }),
      new ColorWheelModule({ mode: "gain" }),
      new ColorWheelModule({ mode: "offset" }),
      new CurvesModule(),
      new SaturationModule(),
      new VibranceModule(),
    ];
    for (const mod of this.modules) {
      mod.onChange = () => this.update();
    }
    this.lutData = this.generate3DLUTData(this.lutSize);
  }

  /** Attaches this extension to an inspector instance and initializes styles. */
  init(inspector: unknown): void {
    this.inspector = inspector;
    LUT3DStyle.init();
    this.update();
  }

  /** Enables or bypasses live grading. */
  setActive(active: boolean): void {
    this.active = Boolean(active);
    this.update();
  }

  /** Recomputes the packed 3D LUT from the ordered enabled module stack. */
  generate3DLUTData(size = this.lutSize): Float32Array {
    return buildLUTData(size, (rgb) => {
      let c: [number, number, number] = [rgb[0], rgb[1], rgb[2]];
      for (const mod of this.modules) {
        c = mod.apply(c);
      }
      return c;
    });
  }

  /** Rebuilds the cached LUT after parameter or module changes. */
  update(): void {
    this.lutData = this.generate3DLUTData(this.lutSize);
  }

  /** Responds to inspector panel layout changes. */
  onLayoutChange(): void {
    for (const mod of this.modules) mod.updateUI();
  }

  /** Responds to horizontal/vertical inspector orientation changes. */
  onOrientationChange(): void {
    for (const mod of this.modules) mod.updateUI();
  }

  /** Serializes grading state and module parameters. */
  serialize(): ColorGradingSerializedState {
    return {
      active: this.active,
      lutSize: this.lutSize,
      modules: this.modules.map((m) => m.toJSON()),
    };
  }

  /** Alias for {@link serialize} used by JSON export flows. */
  toJSON(): ColorGradingSerializedState {
    return this.serialize();
  }

  /** Restores grading state and matching module parameters. */
  deserialize(data: Partial<ColorGradingSerializedState> | null): void {
    if (!data || typeof data !== "object") return;
    if (typeof data.active === "boolean") this.active = data.active;
    if (typeof data.lutSize === "number" && data.lutSize >= 2) {
      this.lutSize = Math.floor(data.lutSize);
    }
    if (Array.isArray(data.modules)) {
      for (let i = 0; i < data.modules.length; i++) {
        const serialized = data.modules[i];
        const target =
          this.modules.find((m) => m.id === serialized?.id) ?? this.modules[i];
        target?.fromJSON(serialized);
      }
    }
    this.update();
  }

  /** Loads serialized grading state (JSON object or string). */
  load(data: string | Partial<ColorGradingSerializedState>): void {
    const parsed =
      typeof data === "string"
        ? (JSON.parse(data) as Partial<ColorGradingSerializedState>)
        : data;
    this.deserialize(parsed);
  }

  /** Detaches from the inspector and clears module callbacks. */
  dispose(): void {
    for (const mod of this.modules) {
      mod.onChange = null;
    }
    this.inspector = null;
  }
}
