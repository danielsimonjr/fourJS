import { COPY_EFFECT } from "@fourjs/render";
import { createTypedShaderDescriptor } from "./typed-shader-descriptor.js";

/** Typed identity pass-through shader backed by `@fourjs/render`'s `COPY_EFFECT`. */
export const BasicShader = createTypedShaderDescriptor(
  "BasicShader",
  {},
  () => COPY_EFFECT,
);
