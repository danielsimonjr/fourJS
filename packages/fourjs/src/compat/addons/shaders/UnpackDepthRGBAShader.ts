import { createDepthVisualizationEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed depth display shader backed by `@fourjs/render`. Reads depth from red, as the r187 module does. */
export const UnpackDepthRGBAShader = createTypedShaderDescriptor(
  "UnpackDepthRGBAShader",
  {
    tDiffuse: { value: null },
    opacity: { value: 1.0 },
  },
  (uniforms) =>
    createDepthVisualizationEffect({
      opacity: readNumberUniform(uniforms, "opacity", 1.0),
    }),
);
