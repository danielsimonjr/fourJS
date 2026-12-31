import { PCFShadowMap, PCFSoftShadowMap } from "./constants.js";
import type { DirectionalLight, PointLight, SpotLight } from "./lights.js";
import type { Object3D } from "./object3d.js";

/** Switches for the native depth atlas belonging to one renderer. */
export class ShadowMap {
  enabled = false;
  autoUpdate = true;
  needsUpdate = false;
  #type: number = PCFShadowMap;

  /** Both PCF identifiers use the native nine-tap filter. */
  get type(): number {
    return this.#type;
  }
  set type(value: number) {
    if (value !== PCFShadowMap && value !== PCFSoftShadowMap)
      throw new RangeError(
        "Supported shadow map types are PCFShadowMap and PCFSoftShadowMap.",
      );
    this.#type = value;
  }
}

/** Lights whose shadow cameras can feed the renderer's depth atlas. */
export type ShadowLight = DirectionalLight | PointLight | SpotLight;

/** Collect authored lights separately from meshes, which must retain their caster flags. */
export function castsShadow(node: Object3D): node is ShadowLight {
  return node.castShadow && "isLight" in node && "shadow" in node;
}

/** Scope the renderer's refresh policy to one synchronous native draw. */
export function drawWithShadows(
  settings: ShadowMap,
  lights: readonly ShadowLight[],
  draw: () => void,
): void {
  if (!lights.length) return draw();
  const { enabled, autoUpdate, needsUpdate } = settings;
  const frozen = !autoUpdate && !needsUpdate;
  const saved = lights.map(({ native }) => {
    const { bias, autoUpdate, needsUpdate } = native.shadow;
    return { native, bias, autoUpdate, needsUpdate };
  });
  let completed = false;
  try {
    for (const light of lights) {
      if (!enabled) {
        // WebGL programs register globally. A different renderer may already
        // have linked the atlas, so gate requests before light collection.
        light.native.castShadow = false;
        continue;
      }
      light.shadow.updateMatrices(light);
      // The adapter stores an inverted bias. Both native backends now add
      // the authored value directly to the receiver's window-space depth.
      const shadow = light.native.shadow;
      shadow.bias = light.shadow.bias;
      if (frozen) shadow.autoUpdate = shadow.needsUpdate = false;
    }
    draw();
    completed = true;
    if (enabled) settings.needsUpdate = false;
  } finally {
    for (const { native, bias, autoUpdate, needsUpdate } of saved) {
      native.castShadow = true;
      native.shadow.bias = bias;
      native.shadow.autoUpdate = autoUpdate;
      // Only a successful, active shadow pass can consume a per-light request.
      if (!completed || !enabled || frozen)
        native.shadow.needsUpdate = needsUpdate;
    }
  }
}
