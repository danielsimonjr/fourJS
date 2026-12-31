import { createHeightNormalEffect } from "@fourjs/render";
import { Vector2 } from "../../math.js";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
  readVec2Uniform,
} from "./typed-shader-descriptor.js";

/** Typed height-to-normal screen shader backed by `@fourjs/render`. */
export const NormalMapShader = createTypedShaderDescriptor(
  "NormalMapShader",
  {
    heightMap: { value: null as unknown },
    resolution: { value: new Vector2(512, 512) },
    scale: { value: new Vector2(1, 1) },
    height: { value: 0.05 },
  },
  (uniforms, ctx) => {
    const [w, h] = readVec2Uniform(uniforms, "resolution", [
      ctx.width,
      ctx.height,
    ]);
    return createHeightNormalEffect(
      Math.max(1, Math.round(w)),
      Math.max(1, Math.round(h)),
      readNumberUniform(uniforms, "height", 0.05),
    );
  },
);
