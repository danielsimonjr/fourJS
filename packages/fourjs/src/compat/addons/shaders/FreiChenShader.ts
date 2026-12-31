import { createImageEdgeEffect } from "@fourjs/render";
import { Vector2 } from "../../math.js";
import {
  createTypedShaderDescriptor,
  readVec2Uniform,
} from "./typed-shader-descriptor.js";

/** Typed Frei-Chen edge-detection screen shader backed by `@fourjs/render`. */
export const FreiChenShader = createTypedShaderDescriptor(
  "FreiChenShader",
  {
    tDiffuse: { value: null as unknown },
    aspect: { value: new Vector2(512, 512) },
  },
  (uniforms, ctx) => {
    const [w, h] = readVec2Uniform(uniforms, "aspect", [ctx.width, ctx.height]);
    return createImageEdgeEffect(
      "frei-chen",
      Math.max(1, Math.round(w)),
      Math.max(1, Math.round(h)),
    );
  },
);
