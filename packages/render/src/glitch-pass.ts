import { SeededRandom } from "@fourjs/core";
import {
  ShaderGraphBuilder,
  type ShaderGraph,
  type ShaderExpression,
} from "@fourjs/materials";
import type { GraphEffect, ScreenEffectRenderer } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";
import { Texture } from "./texture.js";

/** Screen-space parameters for one digital glitch frame. */
export interface DigitalGlitchSettings {
  amount: number;
  angle: number;
  seed: number;
  seedX: number;
  seedY: number;
  distortionX: number;
  distortionY: number;
  bandWidth: number;
}

function glitchGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv(),
    one = b.constant(1);
  const x = uv.swizzle("x"),
    y = uv.swizzle("y");
  const seed = b.uniform("seed", "float"),
    jitter = b.uniform("jitter", "vec2"),
    bands = b.uniform("bands", "vec2"),
    width = b.uniform("bandWidth", "float");
  const sx = jitter.swizzle("x"),
    sy = jitter.swizzle("y"),
    dx = bands.swizzle("x"),
    dy = bands.swizzle("y");
  const within = (p: ShaderExpression, d: ShaderExpression) =>
    one
      .subtract(p.step(d.subtract(width.multiply(seed))))
      .multiply(one.subtract(d.add(width).step(p)));
  const positive = (p: ShaderExpression) => one.subtract(p.step(0));
  const displacedX = x.mix(
    one.subtract(x.add(dx)).mix(dx, positive(sy)),
    within(x, dy),
  );
  const displacedY = y.mix(
    dy.mix(one.subtract(y.add(dy)), positive(sx)),
    within(y, dx),
  );
  const displacement = b
    .sampler("displacement", uv.multiply(seed).multiply(seed))
    .swizzle("xyz")
    .dot([(65536 * 255) / 16777215, (256 * 255) / 16777215, 255 / 16777215]);
  const p = b
    .vec2(displacedX, displacedY)
    .add(jitter.multiply(displacement.multiply(seed).divide(5)));
  const amount = b.uniform("amount", "float"),
    angle = b.uniform("angle", "float");
  const offset = b.vec2(angle.cos(), angle.sin()).multiply(amount),
    middle = b.sampler("source", p);
  const channels = b.vec4(
    b.sampler("source", p.add(offset)).swizzle("x"),
    middle.swizzle("y"),
    b.sampler("source", p.subtract(offset)).swizzle("z"),
    middle.swizzle("w"),
  );
  const coords = uv
    .multiply(b.uniform("size", "vec2"))
    .multiply(2)
    .floor()
    .multiply(seed)
    .multiply([1, 50]);
  const noise = coords
    .dot([12.9898, 78.233])
    .sin()
    .multiply(43758.5453)
    .fract()
    .multiply(amount)
    .multiply(40);
  b.output.color = channels.add(noise);
  return b.graph();
}
let graph: ShaderGraph | undefined;

/** Frame-scheduled digital glitch with a reproducible displacement map and random sequence. */
export class GlitchPass {
  goWild = false;
  readonly #map: Texture;
  #frame = 0;
  #trigger: number;
  private readonly random: () => number;
  constructor(size = 64, random: number | (() => number) = 0) {
    if (typeof random === "number") {
      const stream = new SeededRandom(random);
      this.random = () => stream.nextFloat01();
    } else this.random = random;
    if (!Number.isSafeInteger(size) || size < 1)
      throw new RangeError("Displacement size must be a positive integer.");
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < data.length; i += 4) {
      const value = Math.round(this.random() * 16777215);
      data[i] = value >>> 16;
      data[i + 1] = value >>> 8;
      data[i + 2] = value;
      data[i + 3] = 255;
    }
    this.#map = new Texture({
      width: size,
      height: size,
      data,
      role: "data",
      filter: "nearest",
    });
    this.#trigger = this.trigger();
  }
  private trigger(): number {
    return 120 + Math.floor(this.random() * 121);
  }
  /** Builds a digital glitch with explicit settings, independently of the frame scheduler. */
  effect(width: number, height: number, s: DigitalGlitchSettings): GraphEffect {
    if (
      ![
        width,
        height,
        s.amount,
        s.angle,
        s.seed,
        s.seedX,
        s.seedY,
        s.distortionX,
        s.distortionY,
        s.bandWidth,
      ].every(Number.isFinite) ||
      width <= 0 ||
      height <= 0
    )
      throw new RangeError(
        "Expected finite glitch parameters and positive target dimensions.",
      );
    return {
      kind: "graph",
      graph: (graph ??= glitchGraph()),
      textures: { displacement: this.#map },
      uniforms: {
        size: [width, height],
        amount: s.amount,
        angle: s.angle,
        seed: s.seed,
        jitter: [s.seedX, s.seedY],
        bands: [s.distortionX, s.distortionY],
        bandWidth: s.bandWidth,
      },
    };
  }
  /** Draws a strong burst, weaker trailing frames, or an unmodified copy according to the frame counter. */
  render(
    renderer: ScreenEffectRenderer,
    source: RenderTarget,
    target: RenderTarget | null = null,
  ): void {
    const seed = this.random(),
      phase = this.#frame % this.#trigger,
      strong = this.goWild || phase === 0;
    if (!strong && phase >= this.#trigger / 5) {
      renderer.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: { kind: "copy" },
      });
    } else {
      const amount = this.random() / (strong ? 30 : 90),
        angle = (this.random() * 2 - 1) * Math.PI;
      let seedX: number,
        seedY: number,
        distortionX: number,
        distortionY: number;
      // The two phases consume random values in the order used by r187.
      if (strong) {
        seedX = this.random() * 2 - 1;
        seedY = this.random() * 2 - 1;
        distortionX = this.random();
        distortionY = this.random();
      } else {
        distortionX = this.random();
        distortionY = this.random();
        seedX = (this.random() * 2 - 1) * 0.3;
        seedY = (this.random() * 2 - 1) * 0.3;
      }
      const effect = this.effect(
        target?.width ?? source.width,
        target?.height ?? source.height,
        {
          seed,
          amount,
          angle,
          seedX,
          seedY,
          distortionX,
          distortionY,
          bandWidth: 0.05,
        },
      );
      renderer.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect,
      });
      if (strong) {
        this.#frame = 0;
        this.#trigger = this.trigger();
      }
    }
    this.#frame++;
  }
  /** Releases the displacement texture owned by this pass. */
  dispose(): void {
    this.#map.dispose();
  }
}
