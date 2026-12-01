import type { SceneLights } from "./lights.js";

const watched = new WeakSet<object>();

/** Installed on first use of an authored light shadow. @internal */
export let recordShaderShadowSlots:
  | ((
      lights: SceneLights,
      owners: ReadonlyMap<object, readonly [number, number]>,
      active: boolean,
    ) => void)
  | undefined;

/** Track a light without retaining it after its graph and scene release it. @internal */
export function watchShaderShadow(light: object): void {
  watched.add(light);
  recordShaderShadowSlots ??= (lights, owners, active) => {
    lights.shaderShadowSlots = undefined;
    if (!active) return;
    for (const [owner, [tile]] of owners) {
      if (!watched.has(owner) || tile >= lights.shadowTileCount) continue;
      // Zero is the primary directional. Packed direct lights use slot + 1.
      let slot = 0;
      if (tile !== 0 || lights.shadowCascadeCount === 0) {
        for (; slot < lights.punctualCount; slot++) {
          const entry = lights.shadowPunctualSlot[slot] - 1;
          if (entry >= 0 && lights.shadowPunctualParams[entry * 4] === tile)
            break;
        }
        if (slot === lights.punctualCount) continue;
        slot++;
      }
      (lights.shaderShadowSlots ??= new WeakMap()).set(owner, slot);
    }
  };
}
