import {
  Lensflare as NativeLensflare,
  LensflareElement as NativeLensflareElement,
} from "@fourjs/render";
import { Color } from "../../basic.js";
import { Group } from "../../object3d.js";
import type { Texture } from "../../texture.js";

/** Single lensflare sprite element positioned along the light-to-screen-center axis. */
export class LensflareElement {
  texture: Texture;
  size: number;
  distance: number;
  color: Color;
  readonly native: NativeLensflareElement;

  constructor(
    texture: Texture,
    size = 1,
    distance = 0,
    color: Color = new Color(0xffffff),
  ) {
    this.texture = texture;
    this.size = size;
    this.distance = distance;
    this.color = color;
    this.native = new NativeLensflareElement(texture.native, size, distance, [
      color.r,
      color.g,
      color.b,
    ]);
  }
}

/** Lensflare container backed by native {@link NativeLensflare}. */
export class Lensflare extends Group {
  readonly isLensflare = true;
  readonly elements: LensflareElement[] = [];
  readonly #flare: NativeLensflare;

  constructor() {
    super();
    this.type = "Lensflare";
    this.frustumCulled = false;
    this.#flare = new NativeLensflare();
    this.native.add(this.#flare);
  }

  addElement(element: LensflareElement): void {
    this.elements.push(element);
    this.#flare.addElement(element.native);
  }

  override dispose(): void {
    this.#flare.parent?.remove(this.#flare);
    this.elements.length = 0;
    super.dispose();
  }
}
