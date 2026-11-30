import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import { Vector2 } from "@fourjs/math";
import type { GraphEffect, ScreenEffectRenderer } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

function dotGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const source = b.sampler("source");
  const pixel = b
    .uv()
    .multiply(b.uniform("size", "vec2"))
    .subtract(b.uniform("center", "vec2"));
  const angle = b.uniform("angle", "float"),
    scale = b.uniform("scale", "float");
  const c = angle.cos(),
    s = angle.sin(),
    x = pixel.swizzle("x"),
    y = pixel.swizzle("y");
  const rotatedX = c.multiply(x).subtract(s.multiply(y)).multiply(scale);
  const rotatedY = s.multiply(x).add(c.multiply(y)).multiply(scale);
  const average = source
    .swizzle("x")
    .add(source.swizzle("y"))
    .add(source.swizzle("z"))
    .divide(3);
  const ink = average
    .multiply(10)
    .subtract(5)
    .add(rotatedX.sin().multiply(rotatedY.sin()).multiply(4));
  b.output.color = b.vec4(ink, ink, ink, source.swizzle("w"));
  return b.graph();
}
function filmGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    source = b.sampler("source"),
    base = source.swizzle("xyz");
  const uv = b.uv().add(b.uniform("time", "float")).fract();
  const hash = uv
    .dot([12.9898, 78.233])
    .mod(Math.PI)
    .sin()
    .multiply(43758.5453)
    .fract();
  const grain = base.add(base.multiply(hash.add(0.1).clamp()));
  const rgb = base.mix(grain, b.uniform("intensity", "float"));
  const luma = rgb.dot([0.2126, 0.7152, 0.0722]);
  b.output.color = b.vec4(
    rgb.mix(b.vec3(luma, luma, luma), b.uniform("grayscale", "float")),
    source.swizzle("w"),
  );
  return b.graph();
}
let dots: ShaderGraph | undefined, film: ShaderGraph | undefined;

/** Rotated monochrome halftone in source-pixel coordinates. Source alpha passes through unchanged. */
export class DotScreenPass {
  readonly center: Vector2;
  constructor(
    center: Readonly<{ x: number; y: number }> = new Vector2(0.5, 0.5),
    public angle = 1.57,
    public scale = 1,
  ) {
    this.center = new Vector2(center.x, center.y);
  }
  /** Builds a screen graph effect for the current settings and source resolution. */
  effect(width: number, height: number): GraphEffect {
    if (
      ![
        width,
        height,
        this.center.x,
        this.center.y,
        this.angle,
        this.scale,
      ].every(Number.isFinite) ||
      width <= 0 ||
      height <= 0
    )
      throw new RangeError(
        "Dot screen requires finite parameters and a positive source size",
      );
    return {
      kind: "graph",
      graph: (dots ??= dotGraph()),
      uniforms: {
        size: [width, height],
        center: [this.center.x, this.center.y],
        angle: this.angle,
        scale: this.scale,
      },
    };
  }
  /** Draws one halftone frame to a render target or the drawing buffer. */
  render(
    renderer: ScreenEffectRenderer,
    source: RenderTarget,
    target: RenderTarget | null = null,
  ): void {
    renderer.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target,
      effect: this.effect(source.width, source.height),
    });
  }
}

/** Animated film grain with optional linear-sRGB luminance output. Time is measured in seconds. */
export class FilmPass {
  time = 0;
  constructor(
    public intensity = 0.5,
    public grayscale = false,
  ) {}
  /** Builds the film effect at an absolute time, preserving the pass clock. */
  effect(time = this.time): GraphEffect {
    if (!Number.isFinite(time) || !Number.isFinite(this.intensity))
      throw new RangeError("Film time and intensity must be finite");
    return {
      kind: "graph",
      graph: (film ??= filmGraph()),
      uniforms: {
        time,
        intensity: this.intensity,
        grayscale: Number(this.grayscale),
      },
    };
  }
  /** Draws one frame and advances the per-pass clock by the supplied delta on success. */
  render(
    renderer: ScreenEffectRenderer,
    source: RenderTarget,
    target: RenderTarget | null = null,
    deltaTime = 0,
  ): void {
    const time = this.time + deltaTime;
    renderer.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target,
      effect: this.effect(time),
    });
    this.time = time;
  }
}
