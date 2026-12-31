import { LightProbeGrid } from "@fourjs/scene";
import { LightProbeGridHelper } from "../../../light-probe-grid-helper.js";
import type { LightProbe } from "../../lights.js";
import { Object3D } from "../../object3d.js";

/** Octahedral spherical-harmonics preview helper for a {@link LightProbe}. */
export class LightProbeHelper extends Object3D {
  readonly isLightProbeHelper = true;
  readonly lightProbe: LightProbe;
  readonly size: number;
  readonly #grid: LightProbeGrid;
  readonly #helper: LightProbeGridHelper;

  constructor(lightProbe: LightProbe, size = 1) {
    const grid = new LightProbeGrid(1, 1, 1, 1, 1, 1);
    grid.intensity = lightProbe.intensity;
    const helper = new LightProbeGridHelper(grid, size);
    super(helper);
    this.type = "LightProbeHelper";
    this.lightProbe = lightProbe;
    this.size = size;
    this.#grid = grid;
    this.#helper = helper;
    this.update();
  }

  /** Synchronize the helper's SH coefficients and intensity from `lightProbe`. */
  update(): void {
    const coeffs = this.lightProbe.sh.coefficients;
    const out = this.#grid.coefficients;
    for (let i = 0; i < 9 && i < coeffs.length; i++) {
      out[i * 3] = coeffs[i].x;
      out[i * 3 + 1] = coeffs[i].y;
      out[i * 3 + 2] = coeffs[i].z;
    }
    this.#grid.intensity = this.lightProbe.intensity;
    this.#helper.update();
  }

  override dispose(): void {
    this.#helper.dispose();
    super.dispose();
  }
}
