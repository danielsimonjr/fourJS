import { DirectionalLight } from "../../lights.js";
import type { Object3D } from "../../object3d.js";
import { SunLight } from "../lights/SunLight.js";

/** Record of a {@link SunLight} temporarily swapped with a {@link DirectionalLight}. */
export interface ReplacedSunLightEntry {
  readonly parent: Object3D;
  readonly sunLight: SunLight;
  readonly directionalLight: DirectionalLight;
}

/**
 * Replaces every {@link SunLight} in a scene subtree with an equivalent
 * {@link DirectionalLight} during light-probe baking and returns handles for
 * {@link restoreSunLights}.
 */
export function replaceSunLights(scene: Object3D): ReplacedSunLightEntry[] {
  const sunLights: SunLight[] = [];
  scene.traverse((object) => {
    if (object instanceof SunLight) {
      sunLights.push(object);
    }
  });

  const entries: ReplacedSunLightEntry[] = [];
  for (const sunLight of sunLights) {
    const parent = sunLight.parent;
    if (!parent) continue;

    const directionalLight = new DirectionalLight(
      sunLight.color,
      sunLight.intensity,
    );
    directionalLight.name = sunLight.name;
    directionalLight.visible = sunLight.visible;
    directionalLight.castShadow = sunLight.castShadow;
    directionalLight.position.copy(sunLight.position);
    directionalLight.quaternion.copy(sunLight.quaternion);
    directionalLight.scale.copy(sunLight.scale);
    directionalLight.target = sunLight.target;
    directionalLight.shadow.copy(sunLight.shadow);

    parent.remove(sunLight);
    parent.add(directionalLight);
    entries.push({ parent, sunLight, directionalLight });
  }
  return entries;
}

/** Restores {@link SunLight} instances previously swapped out by {@link replaceSunLights}. */
export function restoreSunLights(
  entries: readonly ReplacedSunLightEntry[],
): void {
  for (const { parent, sunLight, directionalLight } of entries) {
    parent.remove(directionalLight);
    parent.add(sunLight);
    directionalLight.dispose();
  }
}
