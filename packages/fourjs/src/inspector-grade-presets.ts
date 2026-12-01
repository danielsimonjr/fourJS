import type { InspectorGradeStage } from "./inspector-grade-stages.js";
import type { InspectorCurvePoint } from "./inspector-grade-stages.js";

function knots(...xy: readonly [number, number][]): InspectorCurvePoint[] {
  return xy.map(([x, y]) => ({ x, y }));
}
// The source extension restores its default module order for neutral and loads only active
// modules for the five named looks. Opaque renderer/output cards do not change LUT samples.
const stages = {
  "Neutral (Default)": [
    { kind: "whiteBalance" },
    { kind: "lift" },
    { kind: "gamma" },
    { kind: "gain" },
    { kind: "offset" },
    { kind: "curves" },
    { kind: "saturation" },
    { kind: "vibrance" },
  ],
  "Cinematic Teal & Orange": [
    { kind: "whiteBalance", params: { temperature: 15 } },
    { kind: "lift", params: { red: -0.05, green: 0.02, blue: 0.08 } },
    { kind: "gain", params: { red: 0.08, green: 0.03, blue: -0.05 } },
    {
      kind: "curves",
      curves: {
        rgb: knots([0, 0], [0.25, 0.2], [0.75, 0.82], [1, 1]),
        red: knots([0, 0], [0.5, 0.48], [1, 1]),
        blue: knots([0, 0], [0.5, 0.54], [1, 1]),
      },
    },
    { kind: "contrast", params: { contrast: 1.15 } },
  ],
  "Vintage Warm Film": [
    { kind: "whiteBalance", params: { temperature: 25, tint: 5 } },
    { kind: "exposure", params: { exposure: 0.1 } },
    { kind: "lift", params: { red: 0.04, green: 0.02, blue: -0.02 } },
    { kind: "gain", params: { red: 0.06, green: 0.04, blue: -0.04 } },
    {
      kind: "curves",
      curves: {
        rgb: knots([0, 0.05], [0.5, 0.5], [1, 0.95]),
        blue: knots([0, 0.06], [1, 0.9]),
      },
    },
    { kind: "contrast", params: { contrast: 0.92 } },
    { kind: "saturation", params: { saturation: 0.85 } },
  ],
  "Cold Sci-Fi Blue": [
    { kind: "whiteBalance", params: { temperature: -35, tint: -10 } },
    { kind: "lift", params: { red: -0.04, green: -0.01, blue: 0.06 } },
    { kind: "gain", params: { red: -0.06, green: 0.02, blue: 0.1 } },
    {
      kind: "curves",
      curves: { rgb: knots([0, 0], [0.3, 0.22], [0.7, 0.78], [1, 1]) },
    },
    { kind: "contrast", params: { contrast: 1.2 } },
  ],
  "Cyberpunk Neon": [
    { kind: "lift", params: { red: 0.06, green: -0.04, blue: 0.12 } },
    { kind: "gain", params: { red: 0.1, green: -0.02, blue: 0.08 } },
    {
      kind: "curves",
      curves: {
        rgb: knots([0, 0], [0.2, 0.15], [0.8, 0.88], [1, 1]),
        red: knots([0, 0], [0.5, 0.55], [1, 1]),
        blue: knots([0, 0.05], [0.5, 0.6], [1, 1]),
      },
    },
    { kind: "contrast", params: { contrast: 1.25 } },
    { kind: "saturation", params: { saturation: 1.3 } },
    { kind: "vibrance", params: { vibrance: 0.4 } },
  ],
  "High Contrast B&W": [
    {
      kind: "curves",
      curves: { rgb: knots([0, 0], [0.25, 0.15], [0.75, 0.88], [1, 1]) },
    },
    { kind: "contrast", params: { contrast: 1.35 } },
    { kind: "saturation", params: { saturation: 0 } },
  ],
} as const satisfies Record<string, readonly InspectorGradeStage[]>;
/** The six built-in looks available in the grading inspector. */
export type InspectorGradePreset = keyof typeof stages;
export const INSPECTOR_GRADE_PRESETS: readonly InspectorGradePreset[] =
  Object.freeze(Object.keys(stages) as InspectorGradePreset[]);
/** Returns the ordered stage definitions for a built-in color grading look. */
export function presetStages(
  name: InspectorGradePreset,
): readonly InspectorGradeStage[] {
  if (!Object.hasOwn(stages, name))
    throw new RangeError("Unknown color grading preset: " + name);
  return stages[name];
}
