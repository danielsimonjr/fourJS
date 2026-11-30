import { GL, type WebglContext } from "./gl-program.js";

/** GL polygon offset is context state. Cache the signed values actually sent to the driver. */
export class GlPolygonOffset {
  #factor = 0;
  #units = 0;

  apply(
    gl: WebglContext,
    offset?: { readonly factor: number; readonly units: number },
    reversed = false,
  ): void {
    const sign = reversed ? -1 : 1;
    const factor = sign * (offset?.factor ?? 0);
    const units = sign * (offset?.units ?? 0);
    if (factor === this.#factor && units === this.#units) return;
    if (factor || units) {
      if (!this.#factor && !this.#units) gl.enable(GL.POLYGON_OFFSET_FILL);
      gl.polygonOffset!(factor, units);
    } else {
      gl.disable(GL.POLYGON_OFFSET_FILL);
    }
    this.#factor = factor;
    this.#units = units;
  }
}
