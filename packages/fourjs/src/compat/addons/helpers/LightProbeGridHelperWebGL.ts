import { LightProbeGridHelper } from "./LightProbeGridHelper.js";

/** WebGL-compatible probe grid helper displaying each probe as a shaded octahedron. */
export class LightProbeGridHelperWebGL extends LightProbeGridHelper {
  override type = "LightProbeGridHelperWebGL";
}
