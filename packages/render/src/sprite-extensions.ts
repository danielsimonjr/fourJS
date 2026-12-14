import { planeGeometry } from "@fourjs/geometry";
import type { SpriteMaterial, StandardMaterial } from "@fourjs/materials";
import { Group } from "@fourjs/scene";
import { Mesh } from "./mesh.js";
import { Sprite, type SpriteFrame } from "./sprite.js";

/** Source texels in bottom-left atlas coordinates. Each border stays fixed in local
 * units on resize. The caller chooses the initial scale via unitsPerTexel. */
export interface NineSliceOptions {
  frame: SpriteFrame;
  left: number;
  right: number;
  bottom: number;
  top: number;
  unitsPerTexel?: number;
}

/** A centered §55 sprite assembled from nine ordinary, batchable atlas quads. */
export class NineSliceSprite extends Group {
  readonly #parts: Sprite[] = [];
  readonly #left: number;
  readonly #right: number;
  readonly #bottom: number;
  readonly #top: number;

  constructor(material: SpriteMaterial, options: NineSliceOptions) {
    super();
    const {
      frame,
      left,
      right,
      bottom,
      top,
      unitsPerTexel: scale = 1,
    } = options;
    if (
      ![left, right, bottom, top].every((n) => Number.isInteger(n) && n > 0) ||
      !(left + right < frame.width && bottom + top < frame.height) ||
      !Number.isFinite(scale) ||
      scale <= 0
    )
      throw new RangeError(
        "Nine-slice borders must be positive whole texels leaving a positive center, with positive finite scale.",
      );
    this.#left = left * scale;
    this.#right = right * scale;
    this.#bottom = bottom * scale;
    this.#top = top * scale;

    const widths = [left, frame.width - left - right, right];
    const heights = [bottom, frame.height - bottom - top, top];
    let y = frame.y;
    for (const height of heights) {
      let x = frame.x;
      for (const width of widths) {
        const part = new Sprite(material, {
          frame: { x, y, width, height },
          anchor: { x: 0, y: 0 },
        });
        this.add(part);
        this.#parts.push(part);
        x += width;
      }
      y += height;
    }
    this.resize(frame.width * scale, frame.height * scale);
  }

  /** Only center bands stretch. An invalid size leaves the current layout intact. */
  resize(width: number, height: number): this {
    const middleWidth = width - this.#left - this.#right;
    const middleHeight = height - this.#bottom - this.#top;
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      !(middleWidth > 0 && middleHeight > 0)
    )
      throw new RangeError(
        "Nine-slice dimensions must be finite and exceed the fixed borders.",
      );
    let i = 0;
    let y = -height / 2;
    for (const h of [this.#bottom, middleHeight, this.#top]) {
      let x = -width / 2;
      for (const w of [this.#left, middleWidth, this.#right]) {
        const part = this.#parts[i++];
        part.width = w;
        part.height = h;
        part.position.set(x, y, 0);
        x += w;
      }
      y += h;
    }
    return this;
  }
  /** Release all nine owned quads. The material and texture remain shared. */
  dispose(): void {
    for (const part of this.#parts) part.dispose();
  }
}

/** World-space, +Z-facing §55 extension. A lit quad shares §59 lighting,
 * tangent reconstruction and alpha masking with ordinary mapped meshes.
 * The caller owns the material and both maps. */
export class NormalMappedSprite extends Mesh<StandardMaterial> {
  readonly #plane: ReturnType<typeof planeGeometry>;
  constructor(material: StandardMaterial, width = 1, height = 1) {
    if (!material.map || !material.normalMap)
      throw new RangeError(
        "NormalMappedSprite needs a color map and a normal map.",
      );
    const plane = planeGeometry({ width, height });
    super(plane, material);
    this.#plane = plane;
  }
  override dispose(): void {
    super.dispose();
    this.#plane.dispose();
  }
}
