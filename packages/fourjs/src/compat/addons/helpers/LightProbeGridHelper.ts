import { LightProbeGridHelper as NativeLightProbeGridHelper } from "../../../light-probe-grid-helper.js";
import { Object3D } from "../../object3d.js";
import type { LightProbeGrid } from "../lighting/LightProbeGrid.js";

/** Visualizes every probe in a {@link LightProbeGrid} as a diffuse-shaded octahedron. */
export class LightProbeGridHelper extends Object3D {
  readonly isLightProbeGridHelper = true;
  override type = "LightProbeGridHelper";
  declare readonly native: NativeLightProbeGridHelper;
  readonly grid: LightProbeGrid;
  readonly radius: number;

  constructor(grid: LightProbeGrid, radius = 0.05) {
    super(new NativeLightProbeGridHelper(grid.native, radius));
    this.grid = grid;
    this.radius = radius;
  }

  /** Refreshes probe world positions and directional SH colors after grid changes. */
  update(): this {
    this.grid.updateWorldMatrix(true, false);
    this.updateWorldMatrix(true, false);
    this.native.update();
    return this;
  }

  /** Disposes helper geometry, material, and scene node resources. */
  override dispose(): void {
    super.dispose();
  }
}
