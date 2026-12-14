/** Bottom-left texture region in texels. Compatible with Sprite.frame. */
export interface AtlasFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Named, immutable §55 regions on one sheet. No texture data is copied or owned. */
export class SpriteAtlas {
  readonly #frames = new Map<string, AtlasFrame>();
  constructor(
    sheet: { readonly width: number; readonly height: number },
    frames: Readonly<Record<string, AtlasFrame>>,
  ) {
    if (
      !Number.isSafeInteger(sheet.width) ||
      !Number.isSafeInteger(sheet.height) ||
      sheet.width < 1 ||
      sheet.height < 1
    )
      throw new RangeError("Invalid sprite sheet dimensions");
    for (const [name, frame] of Object.entries(frames)) {
      const { x, y, width, height } = frame;
      if (
        !name ||
        ![x, y, width, height].every(Number.isFinite) ||
        x < 0 ||
        y < 0 ||
        width <= 0 ||
        height <= 0 ||
        x + width > sheet.width ||
        y + height > sheet.height
      )
        throw new RangeError("Invalid sprite atlas frame: " + name);
      this.#frames.set(name, Object.freeze({ x, y, width, height }));
    }
  }
  /** Return a validated region. Missing names are authoring errors. */
  get(name: string): AtlasFrame {
    const frame = this.#frames.get(name);
    if (!frame) throw new RangeError("Unknown sprite atlas frame: " + name);
    return frame;
  }
}
