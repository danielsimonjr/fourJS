import { MultiscaleBloomPass } from "@fourjs/render";
import { Vector2, Vector3 } from "../../math.js";
import { checkRaster } from "../../image-utils.js";
import { BloomBase } from "./bloom-base.js";
import {
  effectDestination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Five successively filtered levels of bright linear light, with one RGB tint per level. */
export class UnrealBloomPass extends BloomBase {
  readonly resolution: Vector2;
  readonly nMips = 5;
  bloomTintColors = Array.from(
    { length: this.nMips },
    () => new Vector3(1, 1, 1),
  );
  readonly #bloom = new MultiscaleBloomPass();

  constructor(
    resolution = new Vector2(256, 256),
    public strength = 1,
    public radius = 0,
    public threshold = 0,
  ) {
    checkRaster(resolution.x, resolution.y, 8);
    if (![strength, radius, threshold].every(Number.isFinite))
      throw new RangeError(
        "Bloom requires finite strength, radius and threshold.",
      );
    super();
    this.resolution = new Vector2(resolution.x, resolution.y);
  }

  override setSize(width: number, height: number) {
    super.setSize(width, height);
    this.resolution.set(width, height);
  }

  protected override draw(
    renderer: PassRenderer,
    source: PassTarget,
    target: PassTarget | null,
  ) {
    if (this.bloomTintColors.length !== this.nMips)
      throw new RangeError("Expected five RGB tints.");
    const bloom = this.#bloom;
    bloom.strength = this.strength;
    bloom.radius = this.radius;
    bloom.threshold = this.threshold;
    for (let i = 0; i < this.nMips; i++) {
      const { x, y, z } = this.bloomTintColors[i];
      bloom.tints[i] = [x, y, z];
    }
    bloom.render(
      effectDestination(renderer, target),
      source.native,
      target?.native ?? null,
    );
  }

  override dispose() {
    this.#bloom.dispose();
    super.dispose();
  }
}
