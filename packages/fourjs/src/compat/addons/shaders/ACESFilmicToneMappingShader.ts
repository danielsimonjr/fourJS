import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed ACES Filmic tone-mapping screen shader backed by `@fourjs/render`. */
export const ACESFilmicToneMappingShader = createTypedShaderDescriptor(
  "ACESFilmicToneMappingShader",
  {
    tDiffuse: { value: null as unknown },
    exposure: { value: 1.0 },
  },
  (uniforms) => ({
    kind: "output-transform",
    exposure: readNumberUniform(uniforms, "exposure", 1.0),
    toneMapping: "aces-filmic",
  }),
);
