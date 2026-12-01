import { recordShaderShadowSlots } from "./shader-shadow-slots.js";
import { Matrix4 } from "@fourjs/math";
import type { ShadowMapCapture } from "./shadow-map-viewer.js";
import type { RenderTarget } from "./render-target.js";
import type { SceneLights } from "./lights.js";

interface ShadowPolicy {
  autoUpdate?: boolean;
  needsUpdate?: boolean;
}

/** Tracks the light and projection that actually populated each reusable shadow atlas tile. */
export class ShadowAtlasRefresh {
  readonly owners = new Map<object, readonly [number, number]>();
  readonly #tiles: { owner: WeakRef<object>; projection: Matrix4 }[] = [];
  #storage: object | null = null;
  #columns = 0;
  #size = 0;
  /** Returns a bit mask of valid frozen tiles. A changed projection or allocation needs new depth. */
  retained(lights: SceneLights, storage: object): number {
    if (
      storage !== this.#storage ||
      lights.shadowAtlasColumns !== this.#columns ||
      lights.shadowMapSize !== this.#size
    )
      return 0;
    let mask = 0;
    for (const [owner, [first, count]] of this.owners) {
      const policy = (owner as { shadow?: ShadowPolicy }).shadow;
      if (policy?.autoUpdate !== false || policy.needsUpdate) continue;
      for (
        let i = first;
        i < first + count && i < lights.shadowTileCount;
        i++
      ) {
        const tile = this.#tiles[i];
        if (
          tile?.owner.deref() === owner &&
          tile.projection.equals(lights.shadowTileMatrices[i])
        )
          mask |= 1 << i;
      }
    }
    return mask;
  }
  /** Releases temporary light references and publishes tile ownership to an attached viewer. */
  publish(
    capture: ShadowMapCapture | undefined,
    target: RenderTarget | null,
    lights: SceneLights,
    topFirst: boolean,
  ): void {
    recordShaderShadowSlots?.(lights, this.owners, target !== null);
    if (capture) {
      capture.owners.clear();
      for (const [owner, tiles] of this.owners)
        capture.owners.set(owner, tiles);
    }
    this.owners.clear();
    capture?.publish(target, lights, topFirst);
  }
  /** Commits the atlas only after the pass has been recorded successfully. */
  commit(lights: SceneLights, storage: object): void {
    this.#storage = storage;
    this.#size = lights.shadowMapSize;
    this.#columns = lights.shadowAtlasColumns;
    this.#tiles.length = lights.shadowTileCount;
    for (const [owner, [first, count]] of this.owners) {
      for (
        let i = first;
        i < first + count && i < lights.shadowTileCount;
        i++
      ) {
        const tile = (this.#tiles[i] ??= {
          owner: new WeakRef(owner),
          projection: new Matrix4(),
        });
        if (tile.owner.deref() !== owner) tile.owner = new WeakRef(owner);
        tile.projection.copy(lights.shadowTileMatrices[i]);
      }
      const policy = (owner as { shadow?: ShadowPolicy }).shadow;
      if (policy?.needsUpdate && first < lights.shadowTileCount)
        policy.needsUpdate = false;
    }
  }
}
