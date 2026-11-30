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
