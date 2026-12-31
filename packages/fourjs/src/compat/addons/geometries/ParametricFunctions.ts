import {
  planeSurface as plane,
  kleinSurface as klein,
  mobiusSurface as mobius,
  mobiusTubeSurface as mobius3d,
} from "@fourjs/geometry";

/** Parametric mappings on the unit square. Each writes its result into the supplied vector. */
export const ParametricFunctions = { plane, klein, mobius, mobius3d };
export { plane, klein, mobius, mobius3d };
