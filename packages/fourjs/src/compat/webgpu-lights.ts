import { SpotLight } from "./lights.js";
import type { Texture } from "./texture.js";

/** Spotlight with a borrowed angular intensity map. A missing profile uses the cone falloff. */
export class IESSpotLight extends SpotLight {
  #profile: Texture | null = null;
  get iesMap(): Texture | null {
    return this.#profile;
  }
  set iesMap(profile: Texture | null) {
    this.native.iesMap = profile?.native ?? null;
    this.#profile = profile;
  }
  override copy(source: IESSpotLight, recursive = true): this {
    super.copy(source, recursive);
    this.iesMap = source.iesMap;
    return this;
  }
}

/** Rectangular projection. A null aspect follows the slide dimensions, defaulting to a square. */
export class ProjectorLight extends SpotLight {
  #aspect: number | null = null;
  constructor(...args: ConstructorParameters<typeof SpotLight>) {
    super(...args);
    this.native.projector = true;
  }
  get aspect(): number | null {
    return this.#aspect;
  }
  set aspect(value: number | null) {
    if (value !== null && (!Number.isFinite(value) || value <= 0))
      throw new RangeError("Projector aspect must be finite and positive.");
    this.#aspect = value;
    this.#updateAspect();
  }
  override get map(): Texture | null {
    return super.map;
  }
  override set map(value: Texture | null) {
    super.map = value;
    this.#updateAspect();
  }
  #updateAspect(): void {
    const slide = this.map;
    const ratio =
      this.#aspect ??
      (slide && slide.width && slide.height ? slide.width / slide.height : 1);
    if (this.shadow.aspect !== ratio) this.shadow.aspect = ratio;
  }
  override updateWorldMatrix(
    updateParents: boolean,
    updateChildren: boolean,
    force = false,
  ): void {
    this.#updateAspect();
    super.updateWorldMatrix(updateParents, updateChildren, force);
  }
  override copy(source: ProjectorLight, recursive = true): this {
    super.copy(source, recursive);
    this.aspect = source.aspect;
    return this;
  }
}
