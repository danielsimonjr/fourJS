import { createCopyEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed full-screen copy/opacity shader backed by `@fourjs/render`. */
export const CopyShader = createTypedShaderDescriptor(
  "CopyShader",
  {
    tDiffuse: { value: null as unknown },
    opacity: { value: 1.0 },
  },
  (uniforms) => createCopyEffect(readNumberUniform(uniforms, "opacity", 1.0)),
);
