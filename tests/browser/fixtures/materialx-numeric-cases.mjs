import {
  materialXAtan2 as angle,
  materialXSafePower as power,
  materialXContrast as contrast,
  materialXSmoothstep as smooth,
  materialXConditional as choose,
  materialXSeparate as separate,
} from "@fourjs/materials";
import {
  mx_atan2,
  mx_safepower,
  mx_contrast,
  mx_smoothstep,
  mx_ifgreater,
  mx_ifgreatereq,
  mx_ifequal,
  mx_separate,
  vec3,
  vec4,
} from "three/tsl";

const inputs = [
  [-0.5, 0.25, 2],
  [0.5, -0.25, 2],
  [-0.5, -0.25, 4],
  [0, 0.5, 3],
  [0.25, 0.25, 4],
  [0.5, 0, 2],
];
function hermite(x, l, h) {
  if (h <= l) return Number(x >= h);
  const t = Math.max(0, Math.min(1, (x - l) / Math.max(1e-6, h - l)));
  return (3 - 2 * t) * t * t;
}
export const numericCases = [
  {
    name: "angles and signed powers",
    inputs,
    graph: (b, v) =>
      b.vec3(
        angle(b, v.swizzle("x"), v.swizzle("y")),
        power(b, v, 0.5),
        power(b, v),
      ),
    reference: (v) =>
      vec3(mx_atan2(v.x, v.y), mx_safepower(v, 0.5), mx_safepower(v)),
    evaluate: ([x, y]) => [
      Math.atan2(x, y),
      Math.sign(x) * Math.sqrt(Math.abs(x)),
      x,
    ],
  },
  {
    name: "contrast and defaults",
    inputs,
    graph: (b, v) =>
      b.vec3(
        contrast(b, v, v.swizzle("z"), v.swizzle("y")),
        contrast(b, v),
        angle(b),
      ),
    reference: (v) =>
      vec3(mx_contrast(v, v.z, v.y), mx_contrast(v), mx_atan2()),
    evaluate: ([x, y, z]) => [(x - y) * z + y, x, 0],
  },
  {
    name: "equal, reversed and ordinary smooth edges",
    inputs,
    graph: (b, v) =>
      b.vec3(
        smooth(b, v.swizzle("x")),
        smooth(b, v.swizzle("x"), v.swizzle("y"), v.swizzle("y")),
        smooth(b, v.swizzle("x"), 0.4, -0.2),
      ),
    reference: (v) =>
      vec3(
        mx_smoothstep(v.x),
        mx_smoothstep(v.x, v.y, v.y),
        mx_smoothstep(v.x, 0.4, -0.2),
      ),
    evaluate: ([x, y]) => [hermite(x, 0, 1), Number(x >= y), Number(x >= -0.2)],
  },
  {
    name: "independent smoothstep lanes",
    inputs: [
      [1e-7, 0.25, -0.5],
      [0, 0.5, 0.75],
      [1e-6, 0, -1],
    ],
    graph: (b, v) => smooth(b, v, [0, 0.3, 0.5], [2e-7, 0.3, -0.4]),
    reference: (v) =>
      mx_smoothstep(v, vec3(0, 0.3, 0.5), vec3(2e-7, 0.3, -0.4)),
    evaluate: ([x, y, z]) => [
      hermite(x, 0, 2e-7),
      hermite(y, 0.3, 0.3),
      hermite(z, 0.5, -0.4),
    ],
  },
  {
    name: "scalar conditions with colored branches",
    inputs,
    graph: (b, v) =>
      b.vec3(
        ...["ifgreater", "ifgreatereq", "ifequal"].map((op, i) =>
          choose(b, op, v.swizzle("x"), v.swizzle("y"), v, [4, 5, 6]).swizzle(
            "xyz"[i],
          ),
        ),
      ),
    reference: (v) =>
      vec3(
        mx_ifgreater(v.x, v.y, v, vec3(4, 5, 6)).x,
        mx_ifgreatereq(v.x, v.y, v, vec3(4, 5, 6)).y,
        mx_ifequal(v.x, v.y, v, vec3(4, 5, 6)).z,
      ),
    evaluate: ([x, y, z]) => [x > y ? x : 4, x >= y ? y : 5, x === y ? z : 6],
  },
  ...[
    ["ifgreater", mx_ifgreater, (a, b) => a > b],
    ["ifgreatereq", mx_ifgreatereq, (a, b) => a >= b],
    ["ifequal", mx_ifequal, (a, b) => a === b],
  ].map(([name, fn, cmp]) => ({
    name: "per-lane " + name,
    inputs,
    graph: (b, v) => choose(b, name, v, [0.25, -0.25, 2], v, [-1, -2, -3]),
    reference: (v) => fn(v, vec3(0.25, -0.25, 2), v, vec3(-1, -2, -3)),
    evaluate: (v) =>
      v.map((x, i) => (cmp(x, [0.25, -0.25, 2][i]) ? x : -1 - i)),
  })),
  {
    name: "numbered, named and preserved channels",
    inputs,
    graph: (b, v) =>
      b.vec3(
        separate(b, b.vec4(v, 0.625), "outA"),
        separate(b, v, 2),
        separate(b, separate(b, v, "unknown"), "G"),
      ),
    reference: (v) =>
      vec3(
        mx_separate(vec4(v, 0.625), "outA"),
        mx_separate(v, 2),
        mx_separate(mx_separate(v, "unknown"), "G"),
      ),
    evaluate: ([, y, z]) => [0.625, z, y],
  },
];

/** Typed ports include all eight numeric/selection operations in one UV-driven surface. */
export const numericFile = {
  name: "MaterialX numeric file",
  doc: `<materialx version="1.39">
 <texcoord name="uv" type="vector2"/>
 <separate2 name="lanes" type="multioutput"><input name="in" type="vector2" nodename="uv"/></separate2>
 <contrast name="signed" type="float"><input name="in" type="float" nodename="lanes" output="outx"/><input name="amount" type="float" value="2"/></contrast>
 <atan2 name="angle" type="float"><input name="iny" type="float" nodename="signed"/><input name="inx" type="float" value="1"/></atan2>
 <safepower name="power" type="float"><input name="in1" type="float" nodename="signed"/><input name="in2" type="float" value=".5"/></safepower>
 <smoothstep name="step" type="float"><input name="in" type="float" nodename="lanes" output="outy"/></smoothstep>
 <ifgreater name="red" type="float"><input name="value1" type="float" nodename="lanes" output="outx"/><input name="value2" type="float" value=".5"/><input name="in1" type="float" nodename="angle"/><input name="in2" type="float" value=".125"/></ifgreater>
 <ifgreatereq name="green" type="float"><input name="value1" type="float" nodename="signed"/><input name="value2" type="float" nodename="signed"/><input name="in1" type="float" nodename="power"/><input name="in2" type="float" value=".2"/></ifgreatereq>
 <ifequal name="blue" type="float"><input name="value1" type="float" nodename="lanes" output="outx"/><input name="value2" type="float" nodename="lanes" output="outy"/><input name="in1" type="float" nodename="step"/><input name="in2" type="float" value=".375"/></ifequal>
 <add name="offset" type="float"><input name="in1" type="float" nodename="green"/><input name="in2" type="float" value=".75"/></add>
 <combine3 name="rgb" type="color3"><input name="in1" type="float" nodename="red"/><input name="in2" type="float" nodename="offset"/><input name="in3" type="float" nodename="blue"/></combine3>
 <surface_unlit name="ink" type="surfaceshader"><input name="emission_color" type="color3" nodename="rgb"/></surface_unlit>
 <surfacematerial name="material" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ink"/></surfacematerial>
 </materialx>`,
  expected: (u, v) => {
    const x = 2 * u - 0.5;
    return [
      u > 0.5 ? Math.atan(x) : 0.125,
      0.75 + Math.sign(x) * Math.sqrt(Math.abs(x)),
      u === v ? hermite(v, 0, 1) : 0.375,
    ];
  },
};

export const numericColorFile = {
  name: "scalar results bound to typed color3 ports",
  doc: `<materialx version="1.39">
 <texcoord name="uv" type="vector2"/>
 <separate2 name="lanes" type="multioutput"><input name="in" type="vector2" nodename="uv"/></separate2>
 <combine3 name="varying" type="color3"><input name="in1" type="float" nodename="lanes" output="outx"/><input name="in2" type="float" nodename="lanes" output="outy"/><input name="in3" type="float" value=".125"/></combine3>
 <safepower name="gray" type="color3" nodedef="ND_safepower_color3FA"><input name="in1" type="color3" nodename="varying"/><input name="in2" type="float" value=".5"/></safepower>
 <ifgreater name="picked" type="color3"><input name="value1" type="float" nodename="lanes" output="outy"/><input name="value2" type="float" value=".5"/><input name="in1" type="color3" nodename="gray"/><input name="in2" type="float" value=".375"/></ifgreater>
 <ifequal name="defaultEqual" type="boolean" nodedef="ND_ifequal_booleanB"/>
 <ifequal name="withDefault" type="color3" nodedef="ND_ifequal_color3B"><input name="value1" type="boolean" nodename="defaultEqual"/><input name="value2" type="boolean" value="true"/><input name="in1" type="color3" nodename="picked"/><input name="in2" type="color3" value="0,0,0"/></ifequal>
 <surface_unlit name="ink" type="surfaceshader"><input name="emission_color" type="color3" nodename="withDefault"/></surface_unlit>
 <surfacematerial name="material" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ink"/></surfacematerial>
 </materialx>`,
  expected: (u, v) => Array(3).fill(v > 0.5 ? Math.sqrt(u) : 0.375),
};
