import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget } from "./render-target.js";
import type { Renderer } from "./renderer.js";
/** Encodes the sampled depth as a 24-bit integer for portable RGBA8 readback. */
function captureDepth() {
  const b = new ShaderGraphBuilder("screen");
  const word = b.unary(
    "round",
    b.sampler("sourceDepth").swizzle("x").multiply(16777215),
  );
  b.output.color = b
    .vec4(
      word.divide(65536).floor(),
      word.divide(256).floor().mod(256),
      word.mod(256),
      255,
    )
    .divide(255);
  return b.graph();
}
let depthCapture: ReturnType<typeof captureDepth>;

/** Reads bottom-up 24-bit depth from a sampleable target on either GPU renderer. */
export async function readPackedDepth(
  renderer: Pick<Renderer, "readPixels" | "renderEffect">,
  source: RenderTarget,
): Promise<Uint8Array> {
  if (!renderer.renderEffect || !renderer.readPixels || !source.depthTexture)
    throw new Error(
      "Depth capture requires a sampleable target, fullscreen effects and readback.",
    );
  const { width, height } = source;
  const staging = new RenderTarget({
    width,
    height,
    format: "rgba8",
    depth: false,
  });

  try {
    renderer.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target: staging,
      effect: {
        kind: "graph",
        graph: (depthCapture ??= captureDepth()),
        sourceDepth: true,
      },
    });
    return new Uint8Array(await renderer.readPixels(staging));
  } finally {
    staging.dispose();
  }
}
