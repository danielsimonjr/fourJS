import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

/** Full-frame eye colors rendered by a StereoCamera with aspect 1. */
export interface StereoDisplayInputs {
  readonly left: RenderTarget;
  readonly right: RenderTarget;
}

/** The two column-major RGB correction matrices default to the Dubois red/cyan calibration. */
export interface AnaglyphOptions extends StereoDisplayInputs {
  readonly target?: RenderTarget | null;
  readonly colorMatrixLeft?: readonly number[];
  readonly colorMatrixRight?: readonly number[];
}

/** Interleave onto a target or supply the canvas to track its physical pixel height. */
export type ParallaxBarrierOptions = StereoDisplayInputs &
  (
    | { readonly target: RenderTarget; readonly drawingBuffer?: never }
    | {
        readonly target?: null;
        readonly drawingBuffer: { readonly height: number };
      }
  );

const duboisLeft = Object.freeze([
  0.4561, -0.0400822, -0.0152161, 0.500484, -0.0378246, -0.0205971, 0.176381,
  -0.0157589, -0.00546856,
]);
const duboisRight = Object.freeze([
  -0.0434706, 0.378476, -0.0721527, -0.0879388, 0.73364, -0.112961, -0.00155529,
  -0.0184503, 1.2264,
]);

function stereoGraph(interleaved: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const left = b.sampler("source"),
    right = b.sampler("rightEye");
  if (interleaved) {
    const row = b
      .uv()
      .swizzle("y")
      .multiply(b.uniform("outputHeight", "float"))
      .floor();
    b.output.color = right.mix(left, row.mod(2));
  } else {
    const rgb = b
      .uniform("colorMatrixLeft", "mat3")
      .multiply(left.swizzle("xyz"))
      .add(b.uniform("colorMatrixRight", "mat3").multiply(right.swizzle("xyz")))
      .saturate();
    b.output.color = b.vec4(rgb, left.swizzle("w").max(right.swizzle("w")));
  }
  return b.graph();
}

let anaglyph: ShaderGraph | undefined, barrier: ShaderGraph | undefined;

/** Combines two linear eye images, clamps corrected RGB to [0,1], and preserves the greater alpha. */
export function createAnaglyphPass(options: AnaglyphOptions): EffectRenderPass {
  const { left, right, target } = options;
  return {
    kind: "effect",
    source: left.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: (anaglyph ??= stereoGraph(false)),
      textures: { rightEye: right.colorTexture },
      uniforms: {
        colorMatrixLeft: options.colorMatrixLeft ?? duboisLeft,
        colorMatrixRight: options.colorMatrixRight ?? duboisRight,
      },
    },
  };
}

/** Presents the right eye on even rows counted from the bottom and the left eye on odd rows.
 * Row parity uses the physical destination height at draw time, independently of eye resolution.
 */
export function createParallaxBarrierPass(
  options: ParallaxBarrierOptions,
): EffectRenderPass {
  const { left, right, target } = options;
  const destination = options.target ?? options.drawingBuffer;
  return {
    kind: "effect",
    source: left.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: (barrier ??= stereoGraph(true)),
      textures: { rightEye: right.colorTexture },
      uniforms: {
        get outputHeight() {
          return destination.height;
        },
      },
    },
  };
}
