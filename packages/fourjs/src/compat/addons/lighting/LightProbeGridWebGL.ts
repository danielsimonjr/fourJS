import { LightProbeGrid } from "./LightProbeGrid.js";

/** WebGL-compatible 3D spherical-harmonic light probe volume backed by native {@link LightProbeGrid}. */
export class LightProbeGridWebGL extends LightProbeGrid {
  override type = "LightProbeGridWebGL";
}
