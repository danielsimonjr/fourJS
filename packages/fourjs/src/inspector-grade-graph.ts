import {
  RenderTarget,
  type RenderGraph,
  type EffectRenderPass,
  type ScreenEffectRenderer,
  type ColorLutEffect,
  type OutputTransformEffect,
} from "@fourjs/render";

type MutablePass = {
  -readonly [K in keyof EffectRenderPass]: EffectRenderPass[K];
};

/** Binds the LUT to a resolved compositor pass and drops its temporary surface on release. */
export function bindGradeGraph(
  graph: RenderGraph,
  name: string,
  lut: ColorLutEffect,
  output: (original: OutputTransformEffect) => OutputTransformEffect,
  isEnabled: () => boolean,
  released: () => void,
) {
  const grade = createGradePass(lut, output, isEnabled);
  const release = graph.bindEffectPass(name, grade.draw, () => {
    grade.suspend();
    released();
  });
  return { release, suspend: grade.suspend };
}

/** Applies a LUT after an existing output effect, while retaining a reusable intermediate. */
export function createGradePass(
  lut: ColorLutEffect,
  output: (original: OutputTransformEffect) => OutputTransformEffect,
  isEnabled: () => boolean,
) {
  let scratch: RenderTarget | undefined;
  let intermediate: MutablePass | undefined, graded: MutablePass | undefined;
  const suspend = () => {
    scratch?.dispose();
    scratch = undefined;
    intermediate = undefined;
    graded = undefined;
  };
  const draw = (renderer: ScreenEffectRenderer, pass: EffectRenderPass) => {
    if (!isEnabled()) {
      renderer.renderEffect(pass);
      return;
    }
    let source = pass.source;
    if (pass.effect.kind !== "copy") {
      const width = Math.round(
        pass.rect?.width ?? pass.target?.width ?? source.width,
      );
      const height = Math.round(
        pass.rect?.height ?? pass.target?.height ?? source.height,
      );
      if (width === 0 || height === 0) {
        renderer.renderEffect(pass);
        return;
      }
      const colorSpace =
        pass.effect.kind === "output-transform"
          ? "srgb"
          : (pass.target?.colorSpace ?? source.colorSpace);
      if (scratch && scratch.colorSpace !== colorSpace) suspend();
      scratch ??= new RenderTarget({
        colorSpace,
        width,
        height,
        format: "rgba16float",
        depth: false,
      });
      scratch.resize(width, height);
      intermediate ??= {
        kind: "effect",
        source,
        target: scratch,
        effect: pass.effect,
      };
      intermediate.source = source;
      intermediate.effect =
        pass.effect.kind === "output-transform"
          ? output(pass.effect)
          : pass.effect;
      renderer.renderEffect(intermediate);
      source = scratch.colorTexture;
    }
    graded ??= { kind: "effect", source, effect: lut };
    graded.source = source;
    graded.target = pass.target;
    graded.rect = pass.rect;
    graded.scissor = pass.scissor;
    renderer.renderEffect(graded);
  };
  return { draw, suspend };
}
