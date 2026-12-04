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
  /**
   * Which atlas channels carry the signed distance: `"alpha"` reads the
   * single-channel encoding of `createSdfGlyphAtlas`; `"rgb"` reads a
   * multi-channel (MSDF) atlas of `createMsdfGlyphAtlas` through the median of
   * the three color channels, which keeps corners the averaged channels would
   * round off. Defaults to `"alpha"`.
   */
  channels?: "alpha" | "rgb";
}

const SDF_TEXT_CHANNELS = ["alpha", "rgb"] as const;
type SdfTextChannels = (typeof SDF_TEXT_CHANNELS)[number];

/** Validates {@link SdfTextMaterialOptions.channels} (§85) — refuses; never falls back. */
function requireSdfTextChannels(value: unknown): SdfTextChannels {
  if (value !== "alpha" && value !== "rgb") {
    throw new RangeError(
      `SdfTextMaterial channels must be one of ${SDF_TEXT_CHANNELS.map((one) => JSON.stringify(one)).join(", ")}; ` +
        `got ${JSON.stringify(value)} (§85).`,
    );
  }
  return value;
}

/**
 * Draws a distance atlas on a Text node. Supply an RGBA texture with linear
 * filtering. With `"alpha"` channels the distance is encoded in the alpha
 * channel; with `"rgb"` channels each color channel carries one distance and
 * the sampled distance is their median. The zero contour is 0.5, with
 * increasing values toward the ink. Screen derivatives reconstruct
 * approximately one pixel of edge coverage when the text or camera scale
 * changes. The caller retains the texture.
 */
export class SdfTextMaterial extends NodeMaterial {
  /** Marks this node graph as a glyph material during scene restoration. */
  readonly isSdfTextMaterial = true;

  /** Which atlas channels this material reads the distance from. */
  readonly channels: SdfTextChannels;

  /** Creates the distance shader and binds the caller's atlas and ink. */
  constructor(map: MaterialTexture, options: SdfTextMaterialOptions = {}) {
    const {
      color = [1, 1, 1, 1],
      channels: channelsOption,
      ...state
    } = options;
    const channels = requireSdfTextChannels(channelsOption ?? "alpha");
    const b = new NodeMaterialBuilder();
    const sampled = b.sampler("glyphAtlas");
    let contour = sampled.swizzle("w");
    if (channels === "rgb") {
      // Median of three: max(min(r, g), min(max(r, g), b)) — the same
      // min/max shape `medianOfThree` evaluates on the CPU, so the shader and
      // the oracle agree by construction.
      const low = sampled.swizzle("x").min(sampled.swizzle("y"));
      const high = sampled.swizzle("x").max(sampled.swizzle("y"));
      contour = low.max(high.min(sampled.swizzle("z")));
    }
    const distance = contour.subtract(0.5);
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
    this.channels = channels;
  }

  /** Texture currently bound to the glyph sampler. */
  get map(): MaterialTexture | null {
    return this.getTexture("glyphAtlas");
  }
}
