import {
  NodeMaterial,
  NodeMaterialBuilder,
  type ColorRGBA,
  type MaterialOptions,
  type MaterialTexture,
} from "@fourjs/materials";

/** Translucent ink and optional shared render state for signed-distance text. */
export interface SdfTextMaterialOptions extends MaterialOptions {
  /** Linear RGB and opacity, defaulting to opaque white. */
  color?: ColorRGBA;
}

/**
 * Draws a single-channel distance atlas on a Text node. Supply an RGBA
 * texture with linear filtering and signed distance encoded in its alpha
 * channel. The zero contour is 0.5, with increasing values toward the ink.
 * Screen derivatives reconstruct approximately one pixel of edge coverage
 * when the text or camera scale changes. The caller retains the texture.
 */
export class SdfTextMaterial extends NodeMaterial {
  /** Marks this node graph as a glyph material during scene restoration. */
  readonly isSdfTextMaterial = true;

  /** Creates the distance shader and binds the caller's atlas and ink. */
  constructor(map: MaterialTexture, options: SdfTextMaterialOptions = {}) {
    const { color = [1, 1, 1, 1], ...state } = options;
    const b = new NodeMaterialBuilder();
    const distance = b.sampler("glyphAtlas").swizzle("w").subtract(0.5);
    const coverage = distance
      .divide(distance.fwidth().max(1e-6))
      .add(0.5)
      .clamp(0, 1);
    const ink = b.uniform("ink", "vec4");
    b.output.color = b.vec4(
      ink.swizzle("xyz"),
      ink.swizzle("w").multiply(coverage),
    );
    super(b.graph(), {
      transparent: true,
      blendMode: "source-over",
      depthWrite: false,
      ...state,
      uniforms: { ink: color },
      textures: { glyphAtlas: map },
    });
  }

  /** Texture currently bound to the glyph sampler. */
  get map(): MaterialTexture | null {
    return this.getTexture("glyphAtlas");
  }
}
