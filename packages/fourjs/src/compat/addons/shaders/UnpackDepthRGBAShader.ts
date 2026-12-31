import { createDepthVisualizationEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed RGBA-packed depth unpacking shader backed by `@fourjs/render`. */
export const UnpackDepthRGBAShader = createTypedShaderDescriptor(
  "UnpackDepthRGBAShader",
  {
    tDiffuse: { value: null as unknown },
    opacity: { value: 1.0 },
  },
  (uniforms) =>
    createDepthVisualizationEffect({
      encoding: "rgba",
      opacity: readNumberUniform(uniforms, "opacity", 1.0),
    }),
);
