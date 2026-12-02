import type {
  ShaderGraph,
  ShaderNode,
  ShaderValueType,
} from "@fourjs/materials";
import {
  materialXGradientSource,
  materialXHashSource,
} from "./materialx-gradient-source.js";
import { materialXWorleySource } from "./materialx-worley-source.js";

type Noise = Extract<ShaderNode, { kind: "materialXNoise" }>;

function cellSource(gpu: boolean): string {
  const f = gpu ? "f32" : "float",
    v = gpu ? "vec3f" : "vec3",
    i = gpu ? "vec3i" : "ivec3",
    u = gpu ? "vec3u" : "uvec3",
    local = gpu ? "let" : i;
  // The fourth hash word selects each vector channel. lookup3 mixes three words
  // before adding that word to x and applying the same finalizer used for Perlin.
  return (
    (gpu
      ? "fn mxCell1(p:vec3f, planar:bool)->f32"
      : "float mxCell1(vec3 p, bool planar)") +
    ` {
    return ${f}(woodHash(${i}(floor(p)),planar)) / 4294967295.0;
  }
  ` +
    (gpu
      ? "fn mxCell3(p:vec3f, planar:bool)->vec3f"
      : "vec3 mxCell3(vec3 p, bool planar)") +
    ` {
    ${local} cell=${i}(floor(p));
    if(planar) {
      return ${v}(${u}(woodHash(${i}(cell.xy,0),false),woodHash(${i}(cell.xy,1),false),woodHash(${i}(cell.xy,2),false)))/4294967295.0;
    }
    ${gpu ? "var" : u} q=${gpu ? "bitcast<vec3u>(cell)" : "uvec3(cell)"}+(0xdeadbeefu+29u);
    q.x=(q.x-q.z)^woodRotate(q.z,4u); q.z+=q.y;
    q.y=(q.y-q.x)^woodRotate(q.x,6u); q.x+=q.z;
    q.z=(q.z-q.y)^woodRotate(q.y,8u); q.y+=q.x;
    q.x=(q.x-q.z)^woodRotate(q.z,16u); q.z+=q.y;
    q.y=(q.y-q.x)^woodRotate(q.x,19u); q.x+=q.z;
    q.z=(q.z-q.y)^woodRotate(q.y,4u); q.y+=q.x;
    return ${v}(${u}(mxFinal(q),mxFinal(q+${u}(1u,0u,0u)),mxFinal(q+${u}(2u,0u,0u))))/4294967295.0;
  }
  `
  );
}

/** Samples three gradient channels with one lookup3 hash per lattice corner. */
function vectorGradientSource(gpu: boolean): string {
  const v = gpu ? "vec3f" : "vec3",
    iv = gpu ? "vec3i" : "ivec3",
    uv = gpu ? "vec3u" : "uvec3";
  const choose = gpu ? "select" : "mix";
  const eq = (a: string, b: string) =>
    gpu ? `(${a}==${b})` : `equal(${a},${b})`;
  const lt = (a: string, b: string) =>
    gpu ? `(${a}<${b})` : `lessThan(${a},${b})`;
  const select = (a: string, b: string, condition: string) =>
    `${choose}(${a},${b},${condition})`;
  // Scalar uniform values use a scalar conditional in GLSL; WGSL select accepts both.
  const branch = (a: string, b: string) =>
    gpu ? `select(${a},${b},planar)` : `(planar?${b}:${a})`;
  return (
    (gpu
      ? "fn mxGradient3(p:vec3f,planar:bool)->vec3f"
      : "vec3 mxGradient3(vec3 p,bool planar)") +
    ` {
  ${gpu ? "let" : iv} cell=${iv}(floor(p)); ${gpu ? "let" : v} t=fract(p);
  ${gpu ? "let" : v} fade=t*t*t*(t*(t*6.0-15.0)+10.0);
  ${gpu ? "var" : v} sum=${v}(0.0);
  for(${gpu ? "var" : "int"} z=0;z<${branch("2", "1")};z++) {
   for(${gpu ? "var" : "int"} y=0;y<2;y++) {for(${gpu ? "var" : "int"} x=0;x<2;x++) {
    ${gpu ? "let" : iv} off=${iv}(x,y,z);
    ${gpu ? "let" : "uint"} bits=woodHash(cell+off,planar);
    ${gpu ? "let" : uv} h=${uv}(bits,bits>>8u,bits>>16u)&${uv}(${branch("15u", "7u")});
    ${gpu ? "let" : v} d=t-${v}(off);
    ${gpu ? "let" : v} a=${select(v + "(d.y)", v + "(d.x)", lt("h", uv + "(" + branch("8u", "4u") + ")"))};
    ${gpu ? "var" : v} b=${select(v + "(d.z)", v + "(d.x)", eq("h", uv + "(12u)"))};
    b=${select("b", v + "(d.x)", eq("h", uv + "(14u)"))};
    b=${select("b", v + "(d.y)", lt("h", uv + "(4u)"))};
    if(planar){b=2.0*${select(v + "(d.x)", v + "(d.y)", lt("h", uv + "(4u)"))};}
    ${gpu ? "let" : v} g=${select("-a", "a", eq("(h&" + uv + "(1u))", uv + "(0u)"))}+${select("-b", "b", eq("(h&" + uv + "(2u))", uv + "(0u)"))};
    ${gpu ? "let" : v} w=mix(1.0-fade,fade,${v}(off));
    sum+=g*w.x*w.y*${branch("w.z", "1.0")};
   }}
  }
  return sum*${branch("0.982", "0.6616")};
 }
 `
  );
}

function perlinSource(gpu: boolean): string {
  const v = gpu ? "vec4f" : "vec4",
    v3 = gpu ? "vec3f" : "vec3";
  return (
    (gpu
      ? "fn mxPerlin(p:vec3f, planar:bool, width:i32)->vec4f"
      : "vec4 mxPerlin(vec3 p, bool planar, int width)") +
    ` {
    ${gpu ? "var" : v} result=${v}(0.0);
    if(width>=3){result=${v}(mxGradient3(p,planar),0.0);}else{result.x=woodNoise(p,0u,planar);}
    if(width==4){
      ${gpu ? "let" : "float"} dz=${gpu ? "select(29.0,0.0,planar)" : "(planar ? 0.0 : 29.0)"};
      result.w=woodNoise(p+${v3}(19.0,73.0,dz),0u,planar);
    }
    return result;
  }
  `
  );
}

function fractalSource(gpu: boolean): string {
  const v = gpu ? "vec4f" : "vec4",
    v3 = gpu ? "vec3f" : "vec3";
  return (
    (gpu
      ? "fn mxFractal(position:vec3f, planar:bool, count:i32, lacunarity:f32, diminish:f32, width:i32)->vec4f"
      : "vec4 mxFractal(vec3 position, bool planar, int count, float lacunarity, float diminish, int width)") +
    ` {
    ${gpu ? "var" : v3} p=position;
    ${gpu ? "var" : v3} shifted=position+${v3}(19.0,193.0,17.0);
    ${gpu ? "var" : "float"} amplitude=1.0;
    ${gpu ? "var" : v} sum=${v}(0.0);
    for(${gpu ? "var" : "int"} octave=0;octave<min(count,32);octave++){
      if(width>=3){sum+=amplitude*${v}(mxGradient3(p,planar),0.0);}else{sum.x+=amplitude*woodNoise(p,0u,planar);}
      if(width==2){sum.y+=amplitude*woodNoise(shifted,0u,false);}
      if(width==4){sum.w+=amplitude*woodNoise(shifted,0u,false);}
      p*=lacunarity;shifted*=lacunarity;amplitude*=diminish;
    }
    return sum;
  }
  `
  );
}

/** Emits fixed shader functions required by reachable noise nodes in this stage. */
export function materialXNoiseSource(
  graph: ShaderGraph,
  gpu: boolean,
  reachable?: readonly boolean[],
  alsoReachable?: readonly boolean[],
): string {
  let fields: Set<Noise["field"]> | undefined;
  for (const [index, node] of graph.nodes.entries()) {
    if (
      node.kind === "materialXNoise" &&
      (!reachable || reachable[index] || alsoReachable?.[index])
    )
      (fields ??= new Set()).add(node.field);
  }
  if (!fields) return "";
  let code = materialXHashSource(gpu);
  if (fields.has("perlin") || fields.has("fractal"))
    code += materialXGradientSource(gpu) + vectorGradientSource(gpu);
  if (fields.has("cell") || fields.has("worley")) code += cellSource(gpu);
  if (fields.has("perlin")) code += perlinSource(gpu);
  if (fields.has("fractal")) code += fractalSource(gpu);
  if (fields.has("worley")) code += materialXWorleySource(gpu);
  return code;
}

/** Emits the call for a validated noise node with the original result width. */
export function materialXNoiseCall(
  node: Extract<ShaderNode, { kind: "materialXNoise" }>,
  types: readonly ShaderValueType[],
  gpu: boolean,
): string {
  const planar = types[node.position] === "vec2",
    raw = "n" + node.position;
  const p = planar ? (gpu ? "vec3f" : "vec3") + "(" + raw + ",0.0)" : raw;
  const args = node.parameters.map((id) => "n" + id);
  const asInt = (s: string) => (gpu ? "i32" : "int") + "(" + s + ")";
  const initial = p + ", " + String(planar);
  const swizzle = ["", ".x", ".xy", ".xyz", ""][node.channels];
  switch (node.field) {
    case "perlin":
      return `mxPerlin(${initial}, ${node.channels})${swizzle}`;
    case "cell":
      return (
        (node.channels === 1 ? "mxCell1" : "mxCell3") + "(" + initial + ")"
      );
    case "fractal":
      return `mxFractal(${initial}, ${asInt(args[0])}, ${args[1]}, ${args[2]}, ${node.channels})${swizzle}`;
    case "worley":
      return `mxWorley(${initial}, ${args[0]}, ${asInt(args[1])}, ${asInt(args[2])}, ${node.channels})${node.channels === 3 ? "" : swizzle}`;
  }
}
