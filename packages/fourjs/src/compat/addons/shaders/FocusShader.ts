import { createFocusEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed painterly focus screen shader backed by `@fourjs/render`. */
export const FocusShader = createTypedShaderDescriptor(
  "FocusShader",
  {
    tDiffuse: { value: null as unknown },
    screenWidth: { value: 1024 },
    screenHeight: { value: 1024 },
    sampleDistance: { value: 0.94 },
    waveFactor: { value: 0.00125 },
  },
  (uniforms, ctx) =>
    createFocusEffect(
      readNumberUniform(uniforms, "screenWidth", Math.max(1, ctx.width)),
      readNumberUniform(uniforms, "screenHeight", Math.max(1, ctx.height)),
      readNumberUniform(uniforms, "sampleDistance", 0.94),
      readNumberUniform(uniforms, "waveFactor", 0.00125),
    ),
);
