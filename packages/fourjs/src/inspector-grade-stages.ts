/** Curve channels in the inspector selection order. */
export const gradeCurveChannels = ["rgb", "red", "green", "blue"] as const;
/** The combined RGB curve or an individual color channel. */
export type InspectorCurveChannel = (typeof gradeCurveChannels)[number];
/** Normalized input and output for a grading curve. Points are sorted by increasing input. */
export interface InspectorCurvePoint {
  readonly x: number;
  readonly y: number;
}
/** Optional master (rgb) and individual channel mappings. Missing and empty curves are identity. */
export type InspectorGradeCurves = Partial<
  Record<InspectorCurveChannel, readonly InspectorCurvePoint[]>
>;
/** Independent, mutable point arrays maintained by a curve stage. */
export type EditableGradeCurves = Record<
  InspectorCurveChannel,
  { x: number; y: number }[]
>;

function field(
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  initial = 0,
) {
  return { key, label, min, max, step, initial };
}
/** The shared RGB and master controls identify color-wheel stages in the editor. */
export const gradeWheelFields = ["red", "green", "blue", "master"].map((k) =>
  field(k, k[0].toUpperCase() + k.slice(1), -1, 1, 0.01),
);
/** Numeric ranges, defaults and labels shared by stage validation and the parameter editor. */
export const gradeStageDefinitions = {
  whiteBalance: {
    label: "White balance",
    fields: [
      field("temperature", "Temperature", -100, 100, 1),
      field("tint", "Tint", -100, 100, 1),
    ],
  },
  exposure: {
    label: "Exposure",
    fields: [field("exposure", "Exposure", -3, 3, 0.05)],
  },
  brightness: {
    label: "Brightness",
    fields: [field("brightness", "Brightness", -1, 1, 0.02)],
  },
  hue: { label: "Hue", fields: [field("hue", "Hue shift", -180, 180, 1)] },
  contrast: {
    label: "Contrast",
    fields: [
      field("contrast", "Contrast", 0.2, 2, 0.01, 1),
      field("pivot", "Pivot", 0.1, 0.9, 0.01, 0.5),
    ],
  },
  saturation: {
    label: "Saturation",
    fields: [field("saturation", "Saturation", 0, 2, 0.01, 1)],
  },
  vibrance: {
    label: "Vibrance",
    fields: [field("vibrance", "Vibrance", -1, 1, 0.01)],
  },
  cube: {
    label: "Imported LUT",
    fields: [field("weight", "Mix weight", 0, 1, 0.01, 1)],
  },
  lift: { label: "Lift", fields: gradeWheelFields },
  gamma: { label: "Gamma", fields: gradeWheelFields },
  gain: { label: "Gain", fields: gradeWheelFields },
  offset: { label: "Offset", fields: gradeWheelFields },
  curves: { label: "Curves", fields: [] },
};
/** An editable operation in the color grading pipeline. */
export type InspectorGradeOperation = keyof typeof gradeStageDefinitions;

/** One enabled or bypassed grading stage. Field names correspond to its controls. */
export interface InspectorGradeStage {
  readonly kind: InspectorGradeOperation;
  /** Original CUBE file contents for an imported table. */
  readonly cube?: string;
  readonly enabled?: boolean;
  readonly params?: Readonly<Record<string, number>>;
  /** Only a curves stage accepts channel control points. */
  readonly curves?: InspectorGradeCurves;
}
