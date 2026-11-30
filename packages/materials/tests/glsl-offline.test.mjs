import { expect, it } from "vitest";
import { transpileGlsl } from "../../../tools/transpile-glsl.mjs";
import { analyzeShaderGraph } from "../src/index.js";
it("lowers trusted straight-line GLSL into serializable graph data and reflects named uniforms", () => {
  const graph = transpileGlsl(`uniform float gain;
    vec4 shade(vec2 coord){
      vec3 tint = vec3(0.5);
      float v = -coord.t + (+gain * 2.0e-1);
      return vec4(mix(tint, vec3(abs(v)), clamp(v, 0.0, 1.0)).rgb, 1.);
    }`);
  const copy = JSON.parse(JSON.stringify(graph));
  expect(analyzeShaderGraph(copy).reflection.uniforms).toMatchObject([
    { name: "gain", type: "float" },
  ]);
  expect(copy.nodes).toContainEqual(
    expect.objectContaining({ kind: "swizzle", pattern: "y" }),
  );
  expect(copy.nodes).toContainEqual(
    expect.objectContaining({ kind: "binary", op: "multiply" }),
  );
});
it("rejects unsupported GLSL or inconsistent declarations", () => {
  for (const source of [
    "#define X 1",
    "float unused=1.;",
    "vec4 shade(vec2 uv){return vec4(unknown);}",
    "vec4 shade(vec2 uv){float uv=0.;return vec4(uv);}",
    "vec4 shade(vec2 uv){vec4 x=uv;return x;}",
    "vec4 shade(vec2 uv){return vec4(uv.xr,0.,1.);}",
    "vec4 shade(vec2 uv){return vec4(length(uv,uv));}",
    "vec4 shade(vec2 uv){return uv;}",
    "vec4 shade(vec2 uv){return vec4(1.);} extra",
    "vec4 shade(vec2 uv){for(;;){} }",
  ])
    expect(() => transpileGlsl(source)).toThrow();
});

it("reflects named sampler inputs and retains explicit mip, bias and gradient selection", () => {
  for (const [call, mode] of [
    ["texture2D(tex,uv)", "implicit"],
    ["texture(tex,uv,1.0)", "bias"],
    ["textureLod(tex,uv,2.0)", "level"],
    ["textureGrad(tex,uv,vec2(.1),vec2(.2))", "grad"],
  ]) {
    const graph = transpileGlsl(
      `uniform sampler2D tex; vec4 shade(vec2 uv){return ${call};}`,
    );
    const sample = graph.nodes[graph.color];
    expect(sample).toMatchObject({ kind: "texture", name: "tex" });
    if (mode !== "implicit") expect(sample).toHaveProperty(mode);
    expect(
      analyzeShaderGraph(graph).reflection.textures.map(
        (texture) => texture.name,
      ),
    ).toEqual(["tex"]);
  }
  for (const source of [
    "uniform sampler2D tex; uniform float tex;",
    "uniform float tex; uniform sampler2D tex;",
    "uniform sampler2D tex; uniform sampler2D tex;",
  ])
    expect(() =>
      transpileGlsl(source + "vec4 shade(vec2 uv){return vec4(0.);}"),
    ).toThrow(/duplicate/);
  expect(() =>
    transpileGlsl("vec4 shade(vec2 uv){return texture(missing,uv);}"),
  ).toThrow(/sampler2D/);
});

it("binds only used ShaderToy builtins and reflects channel textures", () => {
  const compile = (body) =>
    transpileGlsl(`void mainImage(out vec4 dst, vec2 p){${body}}`);
  const plain = compile("dst=vec4(iTime); return;");
  expect(plain.nodes.map((n) => n.kind)).toEqual(["time", "compose"]);
  const sampled = compile("dst=texture(iChannel3,p/iResolution.xy);");
  const { reflection } = analyzeShaderGraph(sampled);
  expect(reflection.textures.map((t) => t.name)).toEqual(["iChannel3"]);
  expect(reflection.uniforms.map((u) => u.name)).toEqual(["iResolution"]);
  expect(() => compile("dst=texture(iChannel4,p);")).toThrow(/sampler/);
});
