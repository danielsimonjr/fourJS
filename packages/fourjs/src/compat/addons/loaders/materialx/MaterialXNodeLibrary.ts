import { shaderFrameId, shaderTime } from "@fourjs/materials";
import {
  abs,
  acos,
  add,
  asin,
  atan,
  ceil,
  clamp,
  cos,
  cross,
  distance,
  div,
  dot,
  equal,
  exp,
  float,
  floor,
  greaterThan,
  greaterThanEqual,
  length,
  log,
  max,
  min,
  mix,
  mod,
  mul,
  nativeTslNode,
  normalize,
  pow,
  reflect,
  refract,
  select,
  sign,
  sin,
  smoothstep,
  sqrt,
  sub,
  tan,
  uv,
  vec2,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";
import {
  mxHextileComputeBlendWeights,
  mxHextileCoord,
} from "./MaterialXHextile.js";
import { toVec3Channels } from "./MaterialXUtils.js";
import { materialXConstant } from "./MaterialXConstant.js";
import type { MaterialXParsedPort } from "./parse/MaterialXParser.js";

/** Image file of a MaterialX node with its color space, texture coordinates and output type. */
export interface MaterialXImageInput {
  file: string;
  colorspace?: string;
  texcoord?: TslNode;
  type?: string;
  uaddressmode?: string;
  vaddressmode?: string;
  filtertype?: string;
}

/** Handler compiling a MaterialX node's resolved TSL inputs into an output node. */
export type MaterialXLibraryHandler = (
  inputs: Readonly<Record<string, TslNode>>,
  node?: {
    readonly type?: string;
    readonly inputs?: readonly Partial<MaterialXParsedPort>[];
    readonly attributes?: Readonly<Record<string, string>>;
  },
  resolveImage?: (input: MaterialXImageInput) => TslNode,
) => TslNode;

function constantIndex(index?: TslNode): number {
  if (!index) return 0;
  const value = materialXConstant(index);
  if (value?.length !== 1 || !Number.isSafeInteger(value[0])) {
    throw new RangeError("MaterialX requires a constant integer index.");
  }
  return value[0];
}

function get(
  inputs: Readonly<Record<string, TslNode>>,
  key: string,
  fallback: TslInput = 0,
): TslNode {
  return inputs[key] ?? float(fallback);
}

function rgbToHsvNode(rgb: TslNode): TslNode {
  const c = toVec3Channels(rgb);
  const k = vec4(0, -1 / 3, 2 / 3, -1);
  const p = select(
    greaterThanEqual(c.y, c.z),
    vec4(c.y, c.z, k.x, k.y),
    vec4(c.z, c.y, k.w, k.z),
  );
  const q = select(
    greaterThanEqual(c.x, p.x),
    vec4(c.x, p.y, p.z, c.y),
    vec4(p.x, p.y, p.w, c.x),
  );
  const d = sub(q.x, min(q.w, q.y));
  const e = float(1e-6);
  return vec3(
    abs(add(q.z, div(sub(q.w, q.y), add(mul(6, d), e)))),
    div(d, add(q.x, e)),
    q.x,
  );
}

function hsvToRgbNode(hsv: TslNode): TslNode {
  const c = toVec3Channels(hsv);
  const k = vec4(1, 2 / 3, 1 / 3, 3);
  const p = abs(
    sub(
      mul(
        vec3(c.x, c.x, c.x)
          .add(vec3(k.x, k.y, k.z))
          .fract(),
        6,
      ),
      vec3(k.w, k.w, k.w),
    ),
  );
  return mul(
    c.z,
    mix(vec3(k.x, k.x, k.x), clamp(sub(p, vec3(k.x, k.x, k.x)), 0, 1), c.y),
  );
}

function rotate2dNode(v: TslNode, degrees: TslNode): TslNode {
  const v2 = vec2(v);
  const rad = mul(degrees, -Math.PI / 180);
  const c = cos(rad);
  const s = sin(rad);
  return vec2(sub(mul(v2.x, c), mul(v2.y, s)), add(mul(v2.x, s), mul(v2.y, c)));
}

function rotate3dNode(v: TslNode, degrees: TslNode, axis: TslNode): TslNode {
  const p = toVec3Channels(v);
  const k = normalize(toVec3Channels(axis));
  const rad = mul(degrees, -Math.PI / 180);
  const c = cos(rad);
  const s = sin(rad);
  return add(
    add(mul(p, c), mul(cross(k, p), s)),
    mul(k, mul(dot(k, p), sub(float(1), c))),
  );
}

/** TSL-backed MaterialX standard library node implementations. */
export const MtlXLibrary: Readonly<Record<string, MaterialXLibraryHandler>> =
  Object.freeze({
    constant: (inputs) => get(inputs, "value", 0),
    add: (inputs) => add(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    subtract: (inputs) => sub(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    multiply: (inputs) => mul(get(inputs, "in1", 0), get(inputs, "in2", 1)),
    divide: (inputs) => div(get(inputs, "in1", 0), get(inputs, "in2", 1)),
    modulo: (inputs) => mod(get(inputs, "in1", 0), get(inputs, "in2", 1)),
    absval: (inputs) => abs(get(inputs, "in", 0)),
    floor: (inputs) => floor(get(inputs, "in", 0)),
    ceil: (inputs) => ceil(get(inputs, "in", 0)),
    sqrt: (inputs) => sqrt(get(inputs, "in", 0)),
    ln: (inputs) => log(get(inputs, "in", 1)),
    exp: (inputs) => exp(get(inputs, "in", 0)),
    sin: (inputs) => sin(get(inputs, "in", 0)),
    cos: (inputs) => cos(get(inputs, "in", 0)),
    tan: (inputs) => tan(get(inputs, "in", 0)),
    asin: (inputs) => asin(get(inputs, "in", 0)),
    acos: (inputs) => acos(get(inputs, "in", 0)),
    atan2: (inputs) => atan(get(inputs, "iny", 0), get(inputs, "inx", 1)),
    power: (inputs) => pow(get(inputs, "in1", 0), get(inputs, "in2", 1)),
    safepower: (inputs) => {
      const a = get(inputs, "in1", 0);
      return mul(sign(a), pow(abs(a), get(inputs, "in2", 1)));
    },
    min: (inputs) => min(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    max: (inputs) => max(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    clamp: (inputs) =>
      clamp(
        get(inputs, "in", 0),
        get(inputs, "low", 0),
        get(inputs, "high", 1),
      ),
    mix: (inputs) =>
      mix(get(inputs, "bg", 0), get(inputs, "fg", 0), get(inputs, "mix", 0)),
    smoothstep: (inputs) =>
      smoothstep(
        get(inputs, "low", 0),
        get(inputs, "high", 1),
        get(inputs, "in", 0),
      ),
    invert: (inputs) => sub(get(inputs, "amount", 1), get(inputs, "in", 0)),
    contrast: (inputs) => {
      const pivot = get(inputs, "pivot", 0.5);
      return add(
        mul(sub(get(inputs, "in", 0), pivot), get(inputs, "amount", 1)),
        pivot,
      );
    },
    normalize: (inputs) => normalize(get(inputs, "in", 0)),
    magnitude: (inputs) => length(get(inputs, "in", 0)),
    dotproduct: (inputs) => dot(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    crossproduct: (inputs) =>
      cross(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    distance: (inputs) =>
      distance(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    reflect: (inputs) => reflect(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    refract: (inputs) =>
      refract(
        get(inputs, "in1", 0),
        get(inputs, "in2", 0),
        get(inputs, "ior", 1.5),
      ),
    rotate2d: (inputs) =>
      rotate2dNode(get(inputs, "in", 0), get(inputs, "amount", 0)),
    rotate3d: (inputs) =>
      rotate3dNode(
        get(inputs, "in", 0),
        get(inputs, "amount", 0),
        inputs.axis ?? vec3(0, 1, 0),
      ),
    rgbtohsv: (inputs) => rgbToHsvNode(get(inputs, "in", 0)),
    hsvtorgb: (inputs) => hsvToRgbNode(get(inputs, "in", 0)),
    combine2: (inputs) => vec2(get(inputs, "in1", 0), get(inputs, "in2", 0)),
    combine3: (inputs) =>
      vec3(get(inputs, "in1", 0), get(inputs, "in2", 0), get(inputs, "in3", 0)),
    combine4: (inputs) =>
      vec4(
        get(inputs, "in1", 0),
        get(inputs, "in2", 0),
        get(inputs, "in3", 0),
        get(inputs, "in4", 1),
      ),
    separate2: (inputs) => vec2(get(inputs, "in", 0)),
    separate3: (inputs) => toVec3Channels(get(inputs, "in", 0)),
    separate4: (inputs) => vec4(get(inputs, "in", 0)),
    extract: (inputs) => {
      const component = (["x", "y", "z", "w"] as const)[
        constantIndex(inputs.index)
      ];
      if (!component)
        throw new RangeError("MaterialX extract index is out of range.");
      return get(inputs, "in", 0)[component];
    },
    convert: (inputs, node) => {
      const value = get(inputs, "in", 0);
      switch (node?.type) {
        case "vector2":
          return vec2(value);
        case "vector3":
        case "color3":
          return toVec3Channels(value);
        case "vector4":
        case "color4":
          return vec4(value);
        default:
          return float(value);
      }
    },
    texcoord: (inputs) => uv(constantIndex(inputs.index)),
    image: (inputs, node, resolveImage) => {
      const port = (name: string) =>
        node?.inputs?.find((input) => input.name === name);
      const file = port("file");
      if (!file?.value) throw new Error("MaterialX image requires a file.");
      if (!resolveImage)
        throw new Error("MaterialX image requires a resource resolver.");
      return resolveImage({
        file: (node?.attributes?.fileprefix ?? "") + file.value,
        type: node?.type,
        colorspace: file.colorspace ?? node?.attributes?.colorspace,
        texcoord: inputs.texcoord,
        uaddressmode: port("uaddressmode")?.value,
        vaddressmode: port("vaddressmode")?.value,
        filtertype: port("filtertype")?.value,
      });
    },
    place2d: (inputs) => {
      const coord = inputs.texcoord ?? uv();
      const pivot = inputs.pivot ?? vec2(0, 0);
      const scale = inputs.scale ?? vec2(1, 1);
      const offset = inputs.offset ?? vec2(0, 0);
      const centered = sub(coord, pivot);
      const angle = get(inputs, "rotate", 0);
      const scaleFirst = sub(rotate2dNode(div(centered, scale), angle), offset);
      const translateFirst = div(
        rotate2dNode(sub(centered, offset), angle),
        scale,
      );
      return add(
        select(
          equal(get(inputs, "operationorder"), 1),
          translateFirst,
          scaleFirst,
        ),
        pivot,
      );
    },
    ramplr: (inputs) => {
      const coord = inputs.texcoord ?? uv();
      return mix(
        get(inputs, "valuel", 0),
        get(inputs, "valuer", 1),
        clamp(coord.x, 0, 1),
      );
    },
    ramptb: (inputs) => {
      const coord = inputs.texcoord ?? uv();
      return mix(
        get(inputs, "valueb", 0),
        get(inputs, "valuet", 1),
        clamp(coord.y, 0, 1),
      );
    },
    ramp4: (inputs) => {
      const coord = inputs.texcoord ?? uv();
      const top = mix(
        get(inputs, "valuetl", 0),
        get(inputs, "valuetr", 1),
        clamp(coord.x, 0, 1),
      );
      const bottom = mix(
        get(inputs, "valuebl", 0),
        get(inputs, "valuebr", 1),
        clamp(coord.x, 0, 1),
      );
      return mix(bottom, top, clamp(coord.y, 0, 1));
    },
    splitlr: (inputs) => {
      const coord = inputs.texcoord ?? uv();
      return select(
        greaterThanEqual(coord.x, get(inputs, "center", 0.5)),
        get(inputs, "valuer", 1),
        get(inputs, "valuel", 0),
      );
    },
    splittb: (inputs) => {
      const coord = inputs.texcoord ?? uv();
      return select(
        greaterThanEqual(coord.y, get(inputs, "center", 0.5)),
        get(inputs, "valuet", 1),
        get(inputs, "valueb", 0),
      );
    },
    ifgreater: (inputs) =>
      select(
        greaterThan(get(inputs, "value1", 0), get(inputs, "value2", 0)),
        get(inputs, "in1", 0),
        get(inputs, "in2", 0),
      ),
    ifgreatereq: (inputs) =>
      select(
        greaterThanEqual(get(inputs, "value1", 0), get(inputs, "value2", 0)),
        get(inputs, "in1", 0),
        get(inputs, "in2", 0),
      ),
    ifequal: (inputs) =>
      select(
        equal(get(inputs, "value1", 0), get(inputs, "value2", 0)),
        get(inputs, "in1", 0),
        get(inputs, "in2", 0),
      ),
    hextile: (inputs) => {
      const hex = mxHextileCoord(
        inputs.texcoord ?? uv(),
        get(inputs, "scale", 1),
        get(inputs, "rotation", 0),
        inputs.offset ?? vec2(0, 0),
      );
      return mxHextileComputeBlendWeights(
        vec3(hex.w1, hex.w2, hex.w3),
        get(inputs, "contrast", 0.5),
      );
    },
    time: () => nativeTslNode(shaderTime),
    frame: () => nativeTslNode(shaderFrameId),
  });
