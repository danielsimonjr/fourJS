import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed output tone-mapping and sRGB-encoding shader backed by `@fourjs/render`. */
export const OutputShader = createTypedShaderDescriptor(
  "OutputShader",
  {
    tDiffuse: { value: null as unknown },
    toneMappingExposure: { value: 1 },
  },
  (uniforms, ctx) => ({
    kind: "output-transform",
    exposure: readNumberUniform(
      uniforms,
      "toneMappingExposure",
      ctx.toneMappingExposure ?? 1,
    ),
    ...(ctx.toneMapping !== undefined ? { toneMapping: ctx.toneMapping } : {}),
  }),
);
