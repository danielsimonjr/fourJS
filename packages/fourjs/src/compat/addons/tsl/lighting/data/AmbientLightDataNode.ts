/* oxlint-disable import/no-default-export -- compatibility default export */
import { Color } from "../../../../basic.js";
import type { AmbientLight } from "../../../../lights.js";
import { nativeTslNode, type TslNode } from "../../../../tsl.js";
import { materialValue } from "../../../../tsl-uniforms.js";

type IrradianceBuilder = {
  context: { irradiance: { addAssign(color: TslNode): unknown } };
};

/** Accumulate ambient irradiance in a uniform that refreshes for each render. */
export default class AmbientLightDataNode {
  #color = new Color(0, 0, 0);
  #lights: readonly AmbientLight[] = [];

  /** The node type for render-time updates. */
  readonly updateType = "render";

  /** The live RGB irradiance term. */
  readonly colorNode = nativeTslNode((builder) =>
    materialValue(builder, () => {
      this.update();
      return this.#color;
    }),
  );

  /** The upstream node type identifier. */
  static get type(): string {
    return "AmbientLightDataNode";
  }

  /** Return false because the light list and its values can change. */
  isCacheable(_builder?: unknown): boolean {
    return false;
  }

  /** Set the lights to read on the next render. */
  setLights(lights: readonly AmbientLight[]): this {
    this.#lights = lights;
    return this;
  }

  /** Sum the linear RGB light colors after scaling each color by its intensity. */
  update(): void {
    const color = this.#color;
    color.setRGB(0, 0, 0);
    for (const light of this.#lights) {
      color.r += light.color.r * light.intensity;
      color.g += light.color.g * light.intensity;
      color.b += light.color.b * light.intensity;
    }
  }

  /** Return the irradiance term for a compatibility TSL graph. */
  setup(): TslNode;
  /** Add the irradiance term to a lighting builder. */
  setup(builder: IrradianceBuilder): void;
  setup(builder?: IrradianceBuilder): TslNode | void {
    if (builder) builder.context.irradiance.addAssign(this.colorNode);
    else return this.colorNode;
  }
}
