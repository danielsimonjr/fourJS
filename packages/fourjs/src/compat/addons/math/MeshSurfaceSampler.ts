import { MeshSurfaceSampler as NativeSampler } from "@fourjs/geometry";
import type { ColorRGBA } from "@fourjs/math";
import { MathUtils, type Vector3, type Vector2 } from "../../math.js";
import type { Color } from "../../basic.js";
import type { BufferGeometry } from "../../geometry.js";
import { GLBufferAttribute } from "../../gl-buffer-attribute.js";

/** Sample triangles in local space, optionally biased by a named vertex attribute. */
export class MeshSurfaceSampler {
  readonly geometry: BufferGeometry;
  #random = () => MathUtils.randFloat(0, 1);
  #sampler?: NativeSampler;
  #weight?: string;
  readonly #color: ColorRGBA = [0, 0, 0, 1];
  constructor(mesh: { readonly geometry: BufferGeometry }) {
    this.geometry = mesh.geometry;
  }
  /** Change the per-vertex sampling density. The sampler reads the first channel. */
  setWeightAttribute(name: string | null) {
    this.#weight = name || undefined;
    this.#sampler = undefined;
    return this;
  }
  /** Replace the random source without rebuilding the face distribution. */
  setRandomGenerator(random: () => number) {
    this.#random = random;
    this.#sampler?.setRandomGenerator(random);
    return this;
  }
  /** Build a fresh cumulative triangle distribution from the current geometry. */
  build() {
    const weight = this.#weight;
    if (
      weight &&
      this.geometry.getAttribute(weight) instanceof GLBufferAttribute
    )
      throw new TypeError("Sampling weights require a CPU-readable attribute.");
    this.#sampler = new NativeSampler(
      this.geometry.native,
      this.#random,
      weight,
    );
    return this;
  }
  /** Write the sampled point and any requested attributes into caller-owned objects. */
  sample(
    position: Vector3,
    normal?: Vector3 | null,
    color?: Color | null,
    uv?: Vector2 | null,
  ) {
    if (!this.#sampler || this.#sampler.geometry !== this.geometry.native)
      this.build();
    const sampler = this.#sampler!;
    sampler.sample(position, {
      normal: normal ?? undefined,
      uv: uv ?? undefined,
      color: color ? this.#color : undefined,
    });
    if (color && sampler.geometry.colors)
      color.setRGB(this.#color[0], this.#color[1], this.#color[2]);
    return this;
  }
}
