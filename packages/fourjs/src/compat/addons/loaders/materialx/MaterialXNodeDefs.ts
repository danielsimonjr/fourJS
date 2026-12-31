/** Port signature within a MaterialX node definition. */
export interface MaterialXPortSpec {
  readonly name: string;
  readonly type: string;
  readonly defaultValue?: string;
}

/** Typed MaterialX node definition metadata. */
export interface MaterialXNodeDef {
  readonly name: string;
  readonly category: string;
  readonly type: string;
  readonly inputs: readonly MaterialXPortSpec[];
  readonly outputs: readonly MaterialXPortSpec[];
}

function makeBinaryDefs(
  category: string,
  types: readonly string[],
  in1 = "in1",
  in2 = "in2",
): MaterialXNodeDef[] {
  return types.map((type) => ({
    name: `ND_${category}_${type}`,
    category,
    type,
    inputs: [
      { name: in1, type },
      { name: in2, type },
    ],
    outputs: [{ name: "out", type }],
  }));
}

function makeUnaryDefs(
  category: string,
  types: readonly string[],
  inputName = "in",
): MaterialXNodeDef[] {
  return types.map((type) => ({
    name: `ND_${category}_${type}`,
    category,
    type,
    inputs: [{ name: inputName, type }],
    outputs: [{ name: "out", type }],
  }));
}

const VALUE_TYPES = [
  "float",
  "color3",
  "color4",
  "vector2",
  "vector3",
  "vector4",
] as const;
const VEC_TYPES = ["vector2", "vector3", "vector4"] as const;

const BUILTIN_NODE_DEFS: readonly MaterialXNodeDef[] = Object.freeze([
  ...makeBinaryDefs("add", VALUE_TYPES),
  ...makeBinaryDefs("subtract", VALUE_TYPES),
  ...makeBinaryDefs("multiply", VALUE_TYPES),
  ...makeBinaryDefs("divide", VALUE_TYPES),
  ...makeBinaryDefs("modulo", VALUE_TYPES),
  ...makeBinaryDefs("min", VALUE_TYPES),
  ...makeBinaryDefs("max", VALUE_TYPES),
  ...makeBinaryDefs("power", VALUE_TYPES),
  ...makeBinaryDefs("safepower", VALUE_TYPES),
  ...makeBinaryDefs("atan2", ["float", ...VEC_TYPES], "iny", "inx"),
  ...makeUnaryDefs("absval", VALUE_TYPES),
  ...makeUnaryDefs("floor", VALUE_TYPES),
  ...makeUnaryDefs("ceil", VALUE_TYPES),
  ...makeUnaryDefs("sqrt", VALUE_TYPES),
  ...makeUnaryDefs("ln", VALUE_TYPES),
  ...makeUnaryDefs("exp", VALUE_TYPES),
  ...makeUnaryDefs("sin", VALUE_TYPES),
  ...makeUnaryDefs("cos", VALUE_TYPES),
  ...makeUnaryDefs("tan", VALUE_TYPES),
  ...makeUnaryDefs("asin", VALUE_TYPES),
  ...makeUnaryDefs("acos", VALUE_TYPES),
  ...makeUnaryDefs("normalize", VEC_TYPES),
  ...makeUnaryDefs(
    "constant",
    [...VALUE_TYPES, "integer", "boolean", "string"],
    "value",
  ),
  ...VALUE_TYPES.map((type) => ({
    name: `ND_mix_${type}`,
    category: "mix",
    type,
    inputs: [
      { name: "bg", type },
      { name: "fg", type },
      { name: "mix", type: "float", defaultValue: "0" },
    ],
    outputs: [{ name: "out", type }],
  })),
  ...VALUE_TYPES.map((type) => ({
    name: `ND_clamp_${type}`,
    category: "clamp",
    type,
    inputs: [
      { name: "in", type },
      { name: "low", type: "float", defaultValue: "0" },
      { name: "high", type: "float", defaultValue: "1" },
    ],
    outputs: [{ name: "out", type }],
  })),
  ...VALUE_TYPES.map((type) => ({
    name: `ND_invert_${type}`,
    category: "invert",
    type,
    inputs: [
      { name: "in", type },
      { name: "amount", type: "float", defaultValue: "1" },
    ],
    outputs: [{ name: "out", type }],
  })),
  ...VALUE_TYPES.map((type) => ({
    name: `ND_contrast_${type}`,
    category: "contrast",
    type,
    inputs: [
      { name: "in", type },
      { name: "amount", type: "float", defaultValue: "1" },
      { name: "pivot", type: "float", defaultValue: "0.5" },
    ],
    outputs: [{ name: "out", type }],
  })),
  ...VALUE_TYPES.map((type) => ({
    name: `ND_smoothstep_${type}`,
    category: "smoothstep",
    type,
    inputs: [
      { name: "in", type },
      { name: "low", type: "float", defaultValue: "0" },
      { name: "high", type: "float", defaultValue: "1" },
    ],
    outputs: [{ name: "out", type }],
  })),
  ...VEC_TYPES.map((type) => ({
    name: `ND_dotproduct_${type}`,
    category: "dotproduct",
    type: "float",
    inputs: [
      { name: "in1", type },
      { name: "in2", type },
    ],
    outputs: [{ name: "out", type: "float" }],
  })),
  ...VEC_TYPES.map((type) => ({
    name: `ND_magnitude_${type}`,
    category: "magnitude",
    type: "float",
    inputs: [{ name: "in", type }],
    outputs: [{ name: "out", type: "float" }],
  })),
  ...VEC_TYPES.map((type) => ({
    name: `ND_distance_${type}`,
    category: "distance",
    type: "float",
    inputs: [
      { name: "in1", type },
      { name: "in2", type },
    ],
    outputs: [{ name: "out", type: "float" }],
  })),
  {
    name: "ND_crossproduct_vector3",
    category: "crossproduct",
    type: "vector3",
    inputs: [
      { name: "in1", type: "vector3" },
      { name: "in2", type: "vector3" },
    ],
    outputs: [{ name: "out", type: "vector3" }],
  },
  {
    name: "ND_rotate2d_vector2",
    category: "rotate2d",
    type: "vector2",
    inputs: [
      { name: "in", type: "vector2" },
      { name: "amount", type: "float", defaultValue: "0" },
    ],
    outputs: [{ name: "out", type: "vector2" }],
  },
  {
    name: "ND_rotate3d_vector3",
    category: "rotate3d",
    type: "vector3",
    inputs: [
      { name: "in", type: "vector3" },
      { name: "amount", type: "float", defaultValue: "0" },
      { name: "axis", type: "vector3", defaultValue: "0, 1, 0" },
    ],
    outputs: [{ name: "out", type: "vector3" }],
  },
  {
    name: "ND_rgbtohsv_color3",
    category: "rgbtohsv",
    type: "color3",
    inputs: [{ name: "in", type: "color3" }],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_hsvtorgb_color3",
    category: "hsvtorgb",
    type: "color3",
    inputs: [{ name: "in", type: "color3" }],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_texcoord_vector2",
    category: "texcoord",
    type: "vector2",
    inputs: [{ name: "index", type: "integer", defaultValue: "0" }],
    outputs: [{ name: "out", type: "vector2" }],
  },
  {
    name: "ND_place2d_vector2",
    category: "place2d",
    type: "vector2",
    inputs: [
      { name: "texcoord", type: "vector2" },
      { name: "pivot", type: "vector2", defaultValue: "0, 0" },
      { name: "scale", type: "vector2", defaultValue: "1, 1" },
      { name: "rotate", type: "float", defaultValue: "0" },
      { name: "offset", type: "vector2", defaultValue: "0, 0" },
      { name: "operationorder", type: "integer", defaultValue: "0" },
    ],
    outputs: [{ name: "out", type: "vector2" }],
  },
  ...VALUE_TYPES.map((type) => ({
    name: `ND_image_${type}`,
    category: "image",
    type,
    inputs: [
      { name: "file", type: "filename" },
      { name: "default", type },
      { name: "texcoord", type: "vector2" },
      { name: "uaddressmode", type: "string", defaultValue: "periodic" },
      { name: "vaddressmode", type: "string", defaultValue: "periodic" },
      { name: "filtertype", type: "string", defaultValue: "linear" },
    ],
    outputs: [{ name: "out", type }],
  })),
  ...(["ifgreater", "ifgreatereq", "ifequal"] as const).flatMap((category) =>
    VALUE_TYPES.map((type) => ({
      name: `ND_${category}_${type}`,
      category,
      type,
      inputs: [
        { name: "value1", type: "float", defaultValue: "0" },
        { name: "value2", type: "float", defaultValue: "0" },
        { name: "in1", type },
        { name: "in2", type },
      ],
      outputs: [{ name: "out", type }],
    })),
  ),
  {
    name: "ND_combine2_vector2",
    category: "combine2",
    type: "vector2",
    inputs: [
      { name: "in1", type: "float" },
      { name: "in2", type: "float" },
    ],
    outputs: [{ name: "out", type: "vector2" }],
  },
  {
    name: "ND_combine3_color3",
    category: "combine3",
    type: "color3",
    inputs: [
      { name: "in1", type: "float" },
      { name: "in2", type: "float" },
      { name: "in3", type: "float" },
    ],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_combine4_color4",
    category: "combine4",
    type: "color4",
    inputs: [
      { name: "in1", type: "float" },
      { name: "in2", type: "float" },
      { name: "in3", type: "float" },
      { name: "in4", type: "float" },
    ],
    outputs: [{ name: "out", type: "color4" }],
  },
  {
    name: "ND_separate2_vector2",
    category: "separate2",
    type: "multioutput",
    inputs: [{ name: "in", type: "vector2" }],
    outputs: [
      { name: "outx", type: "float" },
      { name: "outy", type: "float" },
    ],
  },
  {
    name: "ND_separate3_color3",
    category: "separate3",
    type: "multioutput",
    inputs: [{ name: "in", type: "color3" }],
    outputs: [
      { name: "outr", type: "float" },
      { name: "outg", type: "float" },
      { name: "outb", type: "float" },
    ],
  },
  {
    name: "ND_separate4_color4",
    category: "separate4",
    type: "multioutput",
    inputs: [{ name: "in", type: "color4" }],
    outputs: [
      { name: "outr", type: "float" },
      { name: "outg", type: "float" },
      { name: "outb", type: "float" },
      { name: "outa", type: "float" },
    ],
  },
  {
    name: "ND_extract_color3",
    category: "extract",
    type: "float",
    inputs: [
      { name: "in", type: "color3" },
      { name: "index", type: "integer", defaultValue: "0" },
    ],
    outputs: [{ name: "out", type: "float" }],
  },
  {
    name: "ND_heighttonormal_vector3",
    category: "heighttonormal",
    type: "vector3",
    inputs: [
      { name: "in", type: "float" },
      { name: "scale", type: "float", defaultValue: "1" },
    ],
    outputs: [{ name: "out", type: "vector3" }],
  },
  {
    name: "ND_ramplr_color3",
    category: "ramplr",
    type: "color3",
    inputs: [
      { name: "valuel", type: "color3" },
      { name: "valuer", type: "color3" },
      { name: "texcoord", type: "vector2" },
    ],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_ramptb_color3",
    category: "ramptb",
    type: "color3",
    inputs: [
      { name: "valuet", type: "color3" },
      { name: "valueb", type: "color3" },
      { name: "texcoord", type: "vector2" },
    ],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_ramp4_color3",
    category: "ramp4",
    type: "color3",
    inputs: [
      { name: "valuetl", type: "color3" },
      { name: "valuetr", type: "color3" },
      { name: "valuebl", type: "color3" },
      { name: "valuebr", type: "color3" },
      { name: "texcoord", type: "vector2" },
    ],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_splitlr_color3",
    category: "splitlr",
    type: "color3",
    inputs: [
      { name: "valuel", type: "color3" },
      { name: "valuer", type: "color3" },
      { name: "center", type: "float", defaultValue: "0.5" },
      { name: "texcoord", type: "vector2" },
    ],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_splittb_color3",
    category: "splittb",
    type: "color3",
    inputs: [
      { name: "valuet", type: "color3" },
      { name: "valueb", type: "color3" },
      { name: "center", type: "float", defaultValue: "0.5" },
      { name: "texcoord", type: "vector2" },
    ],
    outputs: [{ name: "out", type: "color3" }],
  },
  {
    name: "ND_time_float",
    category: "time",
    type: "float",
    inputs: [{ name: "fps", type: "float", defaultValue: "24" }],
    outputs: [{ name: "out", type: "float" }],
  },
  {
    name: "ND_frame_float",
    category: "frame",
    type: "float",
    inputs: [],
    outputs: [{ name: "out", type: "float" }],
  },
  {
    name: "ND_standard_surface_surfaceshader",
    category: "standard_surface",
    type: "surfaceshader",
    inputs: [
      { name: "base", type: "float", defaultValue: "1" },
      { name: "base_color", type: "color3", defaultValue: "0.8, 0.8, 0.8" },
      { name: "diffuse_roughness", type: "float", defaultValue: "0" },
      { name: "metalness", type: "float", defaultValue: "0" },
      { name: "specular", type: "float", defaultValue: "1" },
      { name: "specular_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "specular_roughness", type: "float", defaultValue: "0.2" },
      { name: "specular_IOR", type: "float", defaultValue: "1.5" },
      { name: "specular_anisotropy", type: "float", defaultValue: "0" },
      { name: "specular_rotation", type: "float", defaultValue: "0" },
      { name: "transmission", type: "float", defaultValue: "0" },
      { name: "transmission_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "transmission_depth", type: "float", defaultValue: "0" },
      { name: "coat", type: "float", defaultValue: "0" },
      { name: "coat_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "coat_roughness", type: "float", defaultValue: "0.1" },
      { name: "coat_IOR", type: "float", defaultValue: "1.5" },
      { name: "sheen", type: "float", defaultValue: "0" },
      { name: "sheen_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "sheen_roughness", type: "float", defaultValue: "0.3" },
      { name: "thin_film_thickness", type: "float", defaultValue: "0" },
      { name: "thin_film_IOR", type: "float", defaultValue: "1.5" },
      { name: "emission", type: "float", defaultValue: "0" },
      { name: "emission_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "opacity", type: "color3", defaultValue: "1, 1, 1" },
      { name: "normal", type: "vector3" },
    ],
    outputs: [{ name: "out", type: "surfaceshader" }],
  },
  {
    name: "ND_open_pbr_surface_surfaceshader",
    category: "open_pbr_surface",
    type: "surfaceshader",
    inputs: [
      { name: "base_weight", type: "float", defaultValue: "1" },
      { name: "base_color", type: "color3", defaultValue: "0.8, 0.8, 0.8" },
      { name: "base_diffuse_roughness", type: "float", defaultValue: "0" },
      { name: "base_metalness", type: "float", defaultValue: "0" },
      { name: "specular_weight", type: "float", defaultValue: "1" },
      { name: "specular_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "specular_roughness", type: "float", defaultValue: "0.3" },
      { name: "specular_ior", type: "float", defaultValue: "1.5" },
      {
        name: "specular_roughness_anisotropy",
        type: "float",
        defaultValue: "0",
      },
      { name: "transmission_weight", type: "float", defaultValue: "0" },
      { name: "transmission_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "transmission_depth", type: "float", defaultValue: "0" },
      {
        name: "transmission_dispersion_scale",
        type: "float",
        defaultValue: "0",
      },
      {
        name: "transmission_dispersion_abbe_number",
        type: "float",
        defaultValue: "20",
      },
      { name: "coat_weight", type: "float", defaultValue: "0" },
      { name: "coat_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "coat_roughness", type: "float", defaultValue: "0" },
      { name: "coat_ior", type: "float", defaultValue: "1.6" },
      { name: "fuzz_weight", type: "float", defaultValue: "0" },
      { name: "fuzz_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "fuzz_roughness", type: "float", defaultValue: "0.5" },
      { name: "thin_film_weight", type: "float", defaultValue: "0" },
      { name: "thin_film_thickness", type: "float", defaultValue: "0.5" },
      { name: "thin_film_ior", type: "float", defaultValue: "1.4" },
      { name: "emission_luminance", type: "float", defaultValue: "0" },
      { name: "emission_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "geometry_opacity", type: "float", defaultValue: "1" },
      { name: "geometry_thin_walled", type: "boolean", defaultValue: "false" },
      { name: "geometry_normal", type: "vector3" },
    ],
    outputs: [{ name: "out", type: "surfaceshader" }],
  },
  {
    name: "ND_gltf_pbr_surfaceshader",
    category: "gltf_pbr",
    type: "surfaceshader",
    inputs: [
      { name: "base_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "metallic", type: "float", defaultValue: "1" },
      { name: "roughness", type: "float", defaultValue: "1" },
      { name: "normal", type: "vector3" },
      { name: "occlusion", type: "float", defaultValue: "1" },
      { name: "transmission", type: "float", defaultValue: "0" },
      { name: "specular", type: "float", defaultValue: "1" },
      { name: "specular_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "ior", type: "float", defaultValue: "1.5" },
      { name: "alpha", type: "float", defaultValue: "1" },
      { name: "alpha_mode", type: "integer", defaultValue: "0" },
      { name: "alpha_cutoff", type: "float", defaultValue: "0.5" },
      { name: "iridescence", type: "float", defaultValue: "0" },
      { name: "iridescence_ior", type: "float", defaultValue: "1.3" },
      { name: "iridescence_thickness", type: "float", defaultValue: "100" },
      { name: "sheen_color", type: "color3", defaultValue: "0, 0, 0" },
      { name: "sheen_roughness", type: "float", defaultValue: "0" },
      { name: "clearcoat", type: "float", defaultValue: "0" },
      { name: "clearcoat_roughness", type: "float", defaultValue: "0" },
      { name: "clearcoat_normal", type: "vector3" },
      { name: "emissive", type: "color3", defaultValue: "0, 0, 0" },
      { name: "emissive_strength", type: "float", defaultValue: "1" },
      { name: "thickness", type: "float", defaultValue: "0" },
      { name: "attenuation_distance", type: "float" },
      { name: "attenuation_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "dispersion", type: "float", defaultValue: "0" },
      { name: "anisotropy_strength", type: "float", defaultValue: "0" },
      { name: "anisotropy_rotation", type: "float", defaultValue: "0" },
    ],
    outputs: [{ name: "out", type: "surfaceshader" }],
  },
  {
    name: "ND_surface_unlit",
    category: "surface_unlit",
    type: "surfaceshader",
    inputs: [
      { name: "emission", type: "float", defaultValue: "1" },
      { name: "emission_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "transmission", type: "float", defaultValue: "0" },
      { name: "transmission_color", type: "color3", defaultValue: "1, 1, 1" },
      { name: "opacity", type: "float", defaultValue: "1" },
    ],
    outputs: [{ name: "out", type: "surfaceshader" }],
  },
  {
    name: "ND_displacement_float",
    category: "displacement",
    type: "displacementshader",
    inputs: [
      { name: "displacement", type: "float", defaultValue: "0" },
      { name: "scale", type: "float", defaultValue: "1" },
    ],
    outputs: [{ name: "out", type: "displacementshader" }],
  },
  {
    name: "ND_displacement_vector3",
    category: "displacement",
    type: "displacementshader",
    inputs: [
      { name: "displacement", type: "vector3", defaultValue: "0, 0, 0" },
      { name: "scale", type: "float", defaultValue: "1" },
    ],
    outputs: [{ name: "out", type: "displacementshader" }],
  },
]);

const BY_NAME = new Map<string, MaterialXNodeDef>(
  BUILTIN_NODE_DEFS.map((def) => [def.name, def]),
);

const BY_CATEGORY = new Map<string, MaterialXNodeDef[]>();
for (const def of BUILTIN_NODE_DEFS) {
  const list = BY_CATEGORY.get(def.category) ?? [];
  list.push(def);
  BY_CATEGORY.set(def.category, list);
}

/** Returns registered MaterialX nodedef names, optionally filtered by node category. */
export function getNodeDefNames(category?: string): string[] {
  if (!category) return BUILTIN_NODE_DEFS.map((def) => def.name);
  return (BY_CATEGORY.get(category) ?? []).map((def) => def.name);
}

/** Resolves a MaterialX nodedef by exact name or by (category, outputType). */
export function resolveNodeDef(
  categoryOrName: string,
  type?: string,
  extraDefs?: ReadonlyMap<string, MaterialXNodeDef>,
): MaterialXNodeDef | undefined {
  if (extraDefs?.has(categoryOrName)) return extraDefs.get(categoryOrName);
  const direct = BY_NAME.get(categoryOrName);
  if (direct) return direct;
  if (extraDefs) {
    for (const def of extraDefs.values()) {
      if (def.category === categoryOrName && (!type || def.type === type)) {
        return def;
      }
    }
  }
  const candidates = BY_CATEGORY.get(categoryOrName);
  if (!candidates?.length) return undefined;
  if (!type) return candidates[0];
  return candidates.find((def) => def.type === type) ?? candidates[0];
}
