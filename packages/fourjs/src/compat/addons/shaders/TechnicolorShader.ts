import { createTechnicolorEffect } from "@fourjs/render";
import { createTypedShaderDescriptor } from "./typed-shader-descriptor.js";

/** Typed two-strip Technicolor screen shader backed by `@fourjs/render`. */
export const TechnicolorShader = createTypedShaderDescriptor(
  "TechnicolorShader",
  {
    tDiffuse: { value: null as unknown },
  },
  () => createTechnicolorEffect(),
);
