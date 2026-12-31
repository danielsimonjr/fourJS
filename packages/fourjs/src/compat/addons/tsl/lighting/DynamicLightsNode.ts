/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PointLight,
  SpotLight,
  type Light,
} from "../../../lights.js";
import { vec3, type TslNode } from "../../../tsl.js";
import AmbientLightDataNode from "./data/AmbientLightDataNode.js";
import DirectionalLightDataNode from "./data/DirectionalLightDataNode.js";
import HemisphereLightDataNode from "./data/HemisphereLightDataNode.js";
import PointLightDataNode from "./data/PointLightDataNode.js";
import SpotLightDataNode from "./data/SpotLightDataNode.js";

/**
 * Dynamic lights container node that packs scene lights into typed per-type
 * data nodes so light counts can change without shader recompilation.
 */
export default class DynamicLightsNode {
  readonly isLightsNode = true;
  readonly isDynamicLightsNode = true;
  readonly ambientData = new AmbientLightDataNode();
  readonly directionalData = new DirectionalLightDataNode();
  readonly hemisphereData = new HemisphereLightDataNode();
  readonly pointData = new PointLightDataNode();
  readonly spotData = new SpotLightDataNode();
  private lights: Light[] = [];

  static get type(): string {
    return "DynamicLightsNode";
  }

  constructor(lights: readonly Light[] = []) {
    this.setLights(lights);
  }

  /** Returns the current flat list of managed scene lights. */
  getBuiltinLights(): Light[] {
    return [...this.lights];
  }

  /** Returns `true` when at least one light is registered. */
  hasLights(): boolean {
    return this.lights.length > 0;
  }

  /** Replaces the managed lights and distributes them into per-type data nodes. */
  setLights(lights: readonly Light[]): this {
    this.lights = [...lights];
    const ambient: AmbientLight[] = [];
    const directional: DirectionalLight[] = [];
    const hemisphere: HemisphereLight[] = [];
    const point: PointLight[] = [];
    const spot: SpotLight[] = [];
    for (const light of this.lights) {
      if (light instanceof AmbientLight) ambient.push(light);
      else if (light instanceof DirectionalLight) directional.push(light);
      else if (light instanceof HemisphereLight) hemisphere.push(light);
      else if (light instanceof PointLight) point.push(light);
      else if (light instanceof SpotLight) spot.push(light);
    }
    this.ambientData.setLights(ambient);
    this.directionalData.setLights(directional);
    this.hemisphereData.setLights(hemisphere);
    this.pointData.setLights(point);
    this.spotData.setLights(spot);
    return this;
  }

  /** Returns a stable bitmask cache key reflecting active light categories. */
  customCacheKey(): number {
    return (
      (this.ambientData.lights.length > 0 ? 1 : 0) |
      (this.directionalData.lights.length > 0 ? 2 : 0) |
      (this.hemisphereData.lights.length > 0 ? 4 : 0) |
      (this.pointData.lights.length > 0 ? 8 : 0) |
      (this.spotData.lights.length > 0 ? 16 : 0)
    );
  }

  /** Builds a combined TSL `vec3` irradiance expression across all dynamic light categories. */
  setupLightsNode(builder?: unknown): TslNode {
    if (!this.hasLights()) return vec3(0, 0, 0);
    return this.ambientData
      .setup(builder)
      .add(this.directionalData.setup(builder))
      .add(this.hemisphereData.setup(builder))
      .add(this.pointData.setup(builder))
      .add(this.spotData.setup(builder));
  }
}

/** Factory creating a {@link DynamicLightsNode} for a scene light list. */
export function dynamicLights(
  lights: readonly Light[] = [],
): DynamicLightsNode {
  return new DynamicLightsNode(lights);
}
