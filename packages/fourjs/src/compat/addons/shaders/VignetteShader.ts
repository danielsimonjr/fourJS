import { createVignetteEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed radial vignette screen shader backed by `@fourjs/render`. */
export const VignetteShader = createTypedShaderDescriptor(
  "VignetteShader",
  {
    tDiffuse: { value: null as unknown },
    offset: { value: 1.0 },
    darkness: { value: 1.0 },
  },
  (uniforms) =>
    createVignetteEffect(
      readNumberUniform(uniforms, "offset", 1.0),
      readNumberUniform(uniforms, "darkness", 1.0),
    ),
);
