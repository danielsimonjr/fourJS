import { createImageEdgeEffect } from "@fourjs/render";
import { Vector2 } from "../../math.js";
import {
  createTypedShaderDescriptor,
  readVec2Uniform,
} from "./typed-shader-descriptor.js";

/** Typed Sobel edge-detection screen shader backed by `@fourjs/render`. */
export const SobelOperatorShader = createTypedShaderDescriptor(
  "SobelOperatorShader",
  {
    tDiffuse: { value: null as unknown },
    resolution: { value: new Vector2(512, 512) },
  },
  (uniforms, ctx) => {
    const [w, h] = readVec2Uniform(uniforms, "resolution", [
      ctx.width,
      ctx.height,
    ]);
    return createImageEdgeEffect(
      "sobel",
      Math.max(1, Math.round(w)),
      Math.max(1, Math.round(h)),
    );
  },
);
