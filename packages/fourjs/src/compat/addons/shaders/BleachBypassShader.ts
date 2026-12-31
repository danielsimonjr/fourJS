import { createBleachBypassEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed bleach-bypass screen shader backed by `@fourjs/render`. */
export const BleachBypassShader = createTypedShaderDescriptor(
  "BleachBypassShader",
  {
    tDiffuse: { value: null as unknown },
    opacity: { value: 1.0 },
  },
  (uniforms) =>
    createBleachBypassEffect(readNumberUniform(uniforms, "opacity", 1.0)),
);
