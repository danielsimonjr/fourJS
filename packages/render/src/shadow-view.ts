import { Frustum, Matrix4 } from "@fourjs/math";
import type { SceneLights } from "./lights.js";

/** A snapshot of one collected shadow camera and its bottom-left atlas viewport. */
export class ShadowView {
  /** Collected light projection times its world-to-view matrix. */
  readonly viewProjection = new Matrix4();
  /** World-space bounds for caster and receiver queries. */
  readonly frustum = new Frustum();
  /** Bottom-left pixel rectangle within the complete atlas. */
  readonly viewport = { x: 0, y: 0, width: 0, height: 0 };

  /**
   * Copies a light's selected cascade or point face from the same collection
   * that populated owners. Returns false and preserves this snapshot when absent.
   * Set topFirst for an atlas whose first raster tile occupies the top row.
   */
  read(
    lights: SceneLights,
    owners: ReadonlyMap<object, readonly [number, number]>,
    light: object,
    face = 0,
    topFirst = false,
  ): boolean {
    const range = owners.get(light);
    if (!range || !Number.isInteger(face) || face < 0 || face >= range[1])
      return false;
    const tile = range[0] + face;
    if (tile < 0 || tile >= lights.shadowTileCount) return false;
    const columns = lights.shadowAtlasColumns;
    const rows = lights.shadowAtlasRows;
    const row = Math.floor(tile / columns);
    this.viewport.width = lights.shadowAtlasWidth / columns;
    this.viewport.height = lights.shadowAtlasHeight / rows;
    this.viewport.x = (tile % columns) * this.viewport.width;
    this.viewport.y = (topFirst ? rows - 1 - row : row) * this.viewport.height;
    this.viewProjection.copy(lights.shadowTileMatrices[tile]);
    this.frustum.setFromViewProjection(this.viewProjection);
    return true;
  }
}
