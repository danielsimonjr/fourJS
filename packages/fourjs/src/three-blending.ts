import {
  customBlending,
  SpriteMaterial,
  type Material,
} from "@fourjs/materials";
import { writeThreeColor } from "./three-color.js";

// r187's contiguous AddEquation…MaxEquation and ZeroFactor…OneMinusConstantAlphaFactor IDs.
export const blendEquations = [
  "add",
  "subtract",
  "reverse-subtract",
  "min",
  "max",
] as const;
export const blendFactors = [
  "zero",
  "one",
  "src",
  "one-minus-src",
  "src-alpha",
  "one-minus-src-alpha",
  "dst-alpha",
  "one-minus-dst-alpha",
  "dst",
  "one-minus-dst",
  "src-alpha-saturated",
  "constant-color",
  "one-minus-constant-color",
  "constant-alpha",
  "one-minus-constant-alpha",
] as const;

// Immutable descriptors let a writer distinguish an unchanged preset from a
// user's custom blend that happens to have the same effective coefficients.
export const threeReplacement = /* @__PURE__ */ customBlending({
  src: "one",
  dst: "zero",
});
export const threeAdditive = /* @__PURE__ */ customBlending({
  src: "src-alpha",
  dst: "one",
  srcAlpha: "one",
  dstAlpha: "one",
});
// Subtractive uses an additive equation with the inverse premultiplied source
// as destination factor. Both these presets preserve destination alpha.
export const threeSubtractive = /* @__PURE__ */ customBlending({
  src: "zero",
  dst: "one-minus-src",
  srcAlpha: "zero",
  dstAlpha: "one",
});
export const threeMultiply = /* @__PURE__ */ customBlending({
  src: "dst",
  dst: "one-minus-src-alpha",
  srcAlpha: "zero",
  dstAlpha: "one",
});

// The native string modes apply the same factor pair to RGB and alpha.
// For example, "additive" has a different alpha factor than AdditiveBlending.
const nativeModes = {
  normal: /* @__PURE__ */ customBlending(),
  additive: /* @__PURE__ */ customBlending({ src: "src-alpha", dst: "one" }),
  premultiplied: /* @__PURE__ */ customBlending({
    src: "one",
    dst: "one-minus-src-alpha",
  }),
  multiply: /* @__PURE__ */ customBlending({ src: "dst", dst: "zero" }),
  screen: /* @__PURE__ */ customBlending({ src: "one", dst: "one-minus-src" }),
};

/** Writes the current blend state, replacing any fields on a retained graph record. */
export function writeThreeBlending(
  m: Material,
  record: Record<string, unknown>,
) {
  const mode = m.blendMode;
  for (const key of [
    "blendSrc",
    "blendDst",
    "blendSrcAlpha",
    "blendDstAlpha",
    "blendEquation",
    "blendEquationAlpha",
    "blendColor",
    "blendAlpha",
  ])
    delete record[key];
  if (record.premultipliedAlpha === true) {
    // Premultiplication is part of the imported graph. A change of fixed
    // function factors cannot turn it into a straight-alpha shader.
    if (typeof mode === "object") {
      if (mode.pipelineKey === threeMultiply.pipelineKey) {
        record.blending = 4;
        return;
      }
      if (mode.pipelineKey === threeSubtractive.pipelineKey) {
        record.blending = 3;
        return;
      }
    }
    throw new TypeError(
      "Supply a material record for this edited premultiplied blend.",
    );
  }
  if (mode === "source-over") {
    record.blending = 1;
    return;
  }
  if (
    mode === threeReplacement ||
    (typeof mode === "string" &&
      !m.transparent &&
      !(m instanceof SpriteMaterial))
  ) {
    record.blending = 0;
    return;
  }
  if (mode === threeAdditive) {
    record.blending = 2;
    return;
  }
  const { rgb, alpha, constant } =
    typeof mode === "string" ? nativeModes[mode] : mode;
  if (
    rgb.dest === "src-alpha-saturated" ||
    alpha.dest === "src-alpha-saturated"
  )
    throw new TypeError("Invalid Three destination blend factor.");
  record.blending = 5;
  record.blendEquation = 100 + blendEquations.indexOf(rgb.operation);
  record.blendSrc = 200 + blendFactors.indexOf(rgb.source);
  record.blendDst = 200 + blendFactors.indexOf(rgb.dest);
  if (
    alpha.operation !== rgb.operation ||
    alpha.source !== rgb.source ||
    alpha.dest !== rgb.dest
  ) {
    record.blendEquationAlpha = 100 + blendEquations.indexOf(alpha.operation);
    record.blendSrcAlpha = 200 + blendFactors.indexOf(alpha.source);
    record.blendDstAlpha = 200 + blendFactors.indexOf(alpha.dest);
  }
  record.blendColor = writeThreeColor(constant);
  record.blendAlpha = constant[3];
}
