import { ColorLutEffect } from "@fourjs/render";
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
import { BrightnessModule } from "./modules/BrightnessModule.js";
import { HueModule } from "./modules/HueModule.js";
import { ImportedCubeModule } from "./modules/ImportedCubeModule.js";
import { ExposureHueModule } from "./modules/ExposureHueModule.js";
import { OutputModule } from "./modules/OutputModule.js";
import { RendererModule } from "./modules/RendererModule.js";
import { SatVibranceModule } from "./modules/SatVibranceModule.js";

interface GradeRenderer {
  bindColorGrading(effect: ColorLutEffect): () => void;
}

const moduleFactories = new Map<string, () => Module>([
  ["whiteBalance", () => new WhiteBalanceModule()],
  ["exposure", () => new ExposureModule()],
  ["contrast", () => new ContrastModule()],
  ["lift", () => new ColorWheelModule({ mode: "lift" })],
  ["gamma", () => new ColorWheelModule({ mode: "gamma" })],
  ["gain", () => new ColorWheelModule({ mode: "gain" })],
  ["offset", () => new ColorWheelModule({ mode: "offset" })],
  ["curves", () => new CurvesModule()],
  ["saturation", () => new SaturationModule()],
  ["vibrance", () => new VibranceModule()],
  ["brightness", () => new BrightnessModule()],
  ["exposureHue", () => new ExposureHueModule()],
  ["hue", () => new HueModule()],
  ["cube", () => new ImportedCubeModule()],
  ["output", () => new OutputModule()],
  ["renderer", () => new RendererModule()],
  ["satVibrance", () => new SatVibranceModule()],
  ["module", () => new Module()],
]);

function generateSamples(
  size: number,
  modules: readonly Module[],
): Float32Array {
  return buildLUTData(size, (rgb) => {
    let color = rgb;
    for (const stage of modules) color = stage.apply(color);
    return color;
  });
}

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
  private effect?: ColorLutEffect;
  private boundRenderer?: GradeRenderer;
  private disconnect?: () => void;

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
    this.bindModuleChanges();
    this.lutData = this.generate3DLUTData(this.lutSize);
  }

  /** Attaches this extension to an inspector instance and initializes styles. */
  init(inspector: unknown): void {
    this.inspector = inspector;
    this.bindModuleChanges();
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
    return generateSamples(size, this.modules);
  }

  /** Rebuilds the cached LUT after parameter or module changes. */
  update(): void {
    this.lutData = this.generate3DLUTData(this.lutSize);
    this.syncRenderer();
  }

  private bindModuleChanges(): void {
    for (const mod of this.modules) mod.onChange = () => this.update();
  }

  private syncRenderer(): void {
    const renderer = this.active
      ? (this.inspector as { renderer?: Partial<GradeRenderer> } | null)
          ?.renderer
      : undefined;
    if (renderer !== this.boundRenderer) {
      this.disconnect?.();
      this.disconnect = undefined;
      this.boundRenderer = undefined;
    }
    if (typeof renderer?.bindColorGrading !== "function") return;
    if (this.effect) this.effect.setSamples(this.lutData, this.lutSize);
    else {
      this.effect = new ColorLutEffect({
        size: this.lutSize,
        rgb: this.lutData,
        domainMin: [0, 0, 0],
        domainMax: [1, 1, 1],
      });
    }
    if (!this.disconnect) {
      const bind = renderer as GradeRenderer;
      this.disconnect = bind.bindColorGrading(this.effect);
      this.boundRenderer = bind;
    }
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
    const size = data.lutSize === undefined ? this.lutSize : data.lutSize;
    const snapshots = new Map<Module, ModuleJSON>();
    let modules = this.modules;
    let samples: Float32Array;
    try {
      if (data.modules !== undefined) {
        if (!Array.isArray(data.modules))
          throw new TypeError(
            "Expected an ordered color grading module stack.",
          );
        modules = data.modules.map((saved) => {
          if (!saved || typeof saved.id !== "string")
            throw new TypeError("Expected a color grading module ID.");
          const custom = this.modules.find(
            (module) => module.id === saved.id && !snapshots.has(module),
          );
          const target = custom ?? moduleFactories.get(saved.id)?.();
          if (!target)
            throw new TypeError("Unknown color grading module: " + saved.id);
          if (target === custom) snapshots.set(target, target.toJSON());
          target.fromJSON(saved);
          return target;
        });
      }
      samples = generateSamples(size, modules);
    } catch (error) {
      for (const [module, saved] of snapshots) module.fromJSON(saved);
      throw error;
    }
    if (modules !== this.modules) {
      for (const mod of this.modules) mod.onChange = null;
      this.modules = modules;
      this.bindModuleChanges();
    }
    this.lutSize = size;
    this.lutData = samples;
    if (typeof data.active === "boolean") this.active = data.active;
    this.syncRenderer();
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
    this.disconnect?.();
    this.disconnect = undefined;
    this.boundRenderer = undefined;
    this.effect?.dispose();
    this.effect = undefined;
    for (const mod of this.modules) mod.onChange = null;
    this.inspector = null;
  }
}
