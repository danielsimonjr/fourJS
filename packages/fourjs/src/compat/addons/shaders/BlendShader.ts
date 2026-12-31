import { createBlendEffect, createCopyEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
  resolveNativeTexture,
} from "./typed-shader-descriptor.js";

/** Typed two-texture blend screen shader backed by `@fourjs/render`. */
export const BlendShader = createTypedShaderDescriptor(
  "BlendShader",
  {
    tDiffuse1: { value: null as unknown },
    tDiffuse2: { value: null as unknown },
    mixRatio: { value: 0.5 },
    opacity: { value: 1.0 },
  },
  (uniforms) => {
    const opacity = readNumberUniform(uniforms, "opacity", 1.0);
    const second = resolveNativeTexture(uniforms.tDiffuse2?.value);
    if (!second) return createCopyEffect(opacity);
    return createBlendEffect(
      second,
      readNumberUniform(uniforms, "mixRatio", 0.5),
      opacity,
    );
  },
);
