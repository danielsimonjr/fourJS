import { createSepiaEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed sepia tone screen shader backed by `@fourjs/render`. */
export const SepiaShader = createTypedShaderDescriptor(
  "SepiaShader",
  {
    tDiffuse: { value: null as unknown },
    amount: { value: 1.0 },
  },
  (uniforms) => createSepiaEffect(readNumberUniform(uniforms, "amount", 1.0)),
);
