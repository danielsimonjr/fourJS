import { it, expect } from "vitest";
import {
  GLSLNodeBuilder,
  WGSLNodeBuilder,
  Texture,
  BufferAttribute,
  NodeAttribute,
} from "three/webgpu";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";

const renderer = {
  backend: { utils: { getTextureSampleData: () => ({ primarySamples: 1 }) } },
  debug: { diagnostics: {} },
  hasFeature: () => false,
};
const compact = (s) => s.replaceAll(/\s+/g, "");

it("uses the same 2D sampler overloads, LOD operands and gather channel as the r187 builders", () => {
  const b = new NodeMaterialBuilder();
  const uv = b.uv(),
    tex = b.sampler("map", uv),
    lev = b.uniform("level", "float"),
    dx = b.uniform("dx", "vec2"),
    dy = b.uniform("dy", "vec2");
  const operations = [
    tex,
    b.textureLod(tex, "level", lev),
    b.textureLod(tex, "bias", lev),
    b.textureLod(tex, "grad", dx, dy),
    b.gatherTexture("map", uv, 1),
    b.loadTexel("map", uv, lev),
    b.vec4(b.textureSize("map", lev), 0, 1),
  ];
  b.output.color = operations.reduce((a, v) => a.add(v));
  const graph = b.graph();
  const fragment = compact(emitShaderGraphGlsl(graph).fragment);
  const code = compact(emitShaderGraphWgsl(graph).code);
  const gl = new GLSLNodeBuilder(null, renderer),
    wg = new WGSLNodeBuilder(null, renderer);
  gl.shaderStage = wg.shaderStage = "fragment";
  const texture = new Texture();
  expect(wg.isSampleCompare(texture)).toBe(false);
  expect(wg.isUnfilterable(texture)).toBe(false);
  const coords = "n" + uv.nodeId,
    level = "n" + lev.nodeId,
    grad = ["n" + dx.nodeId, "n" + dy.nodeId];
  for (const snippet of [
    gl.generateTexture(texture, "s_map", coords),
    gl.generateTextureLevel(texture, "s_map", coords, level),
    gl.generateTextureBias(texture, "s_map", coords, level),
    gl.generateTextureGrad(texture, "s_map", coords, grad),
    gl.generateTextureLoad(texture, "s_map", "ivec2(" + coords + ")", level),
    gl.generateTextureSize(texture, "s_map", "int(" + level + ")"),
  ])
    expect(fragment).toContain(compact(snippet));
  // ES 3.0 uses helpers with different parameter order for gather.
  const gather = gl.generateTextureGather(
    texture,
    "s_map",
    coords,
    "1",
    null,
    "ivec2(0)",
    "false",
  );
  expect(compact(gather)).toContain(
    "tsl_textureGather(1,s_map," + coords + ",",
  );
  expect(fragment).toContain("gatherChannel(s_map," + coords + ",1)");
  for (const snippet of [
    wg.generateTexture(texture, "t_map", coords),
    wg.generateTextureLevel(texture, "t_map", coords, level),
    wg.generateTextureSampleLevel(texture, "t_map", coords, level),
    wg.generateTextureBias(texture, "t_map", coords, level),
    wg.generateTextureGrad(texture, "t_map", coords, grad),
    wg.generateTextureGather(texture, "t_map", coords, "1"),
    wg.generateTextureLoad(
      texture,
      "t_map",
      "vec2<i32>(" + coords + ")",
      level,
    ),
    wg.generateTextureSize(texture, "t_map", "i32(" + level + ")"),
  ]) {
    // Sampler bindings have separate names. Both integer mip types are legal for this load.
    expect(code).toContain(
      compact(snippet)
        .replace("t_map_sampler", "s_map")
        .replace("u32(" + level + ")", "i32(" + level + ")"),
    );
  }
});

it.each([
  ["snorm", "Snorm"],
  ["unorm", "Unorm"],
  ["float16", "Half"],
])(
  "emits the r187 %s two-lane pack, unpack, bitcast and derivative",
  (encoding, stem) => {
    const b = new NodeMaterialBuilder();
    const uv = b.uv(),
      word = b.packed("pack" + stem + "2x16", uv);
    const pair = b.packed("unpack" + stem + "2x16", word),
      x = b.bitcast(word, "float");
    b.output.color = b.vec4(pair, x, b.unary("dFdx", x));
    const graph = b.graph(),
      gl = new GLSLNodeBuilder(null, renderer),
      wg = new WGSLNodeBuilder(null, renderer);
    const { fragment } = emitShaderGraphGlsl(graph),
      { code } = emitShaderGraphWgsl(graph);
    for (const [operation, input, left, right, type] of [
      [
        word,
        uv,
        gl.getFloatPackingMethod(encoding),
        wg.getFloatPackingMethod(encoding),
        "uint",
      ],
      [
        pair,
        word,
        gl.getFloatUnpackingMethod(encoding),
        wg.getFloatUnpackingMethod(encoding),
        "vec2",
      ],
      [
        x,
        word,
        gl.getBitcastMethod("float", "uint"),
        wg.getBitcastMethod("float"),
        "float",
      ],
    ]) {
      const name = "n" + operation.nodeId,
        arg = "(n" + input.nodeId + ");";
      expect(fragment).toContain(
        gl.generateVarStatement(type, name) + " = " + left + arg,
      );
      expect(code).toContain(
        wg.generateLetStatement(type, name) +
          " : " +
          wg.getType(type) +
          " = " +
          right +
          arg,
      );
    }
    const arg = "(n" + x.nodeId + ");";
    expect(fragment).toContain(gl.getMethod("dFdx") + arg);
    expect(code).toContain(wg.getMethod("dFdx") + arg);
  },
);

it("shares r187 indexed vertex and fragment-facing builtins across the two stage interfaces", () => {
  const b = new NodeMaterialBuilder();
  const x = b.packed("uintToFloat", b.meshIndex("vertex")),
    y = b.packed("uintToFloat", b.meshIndex("instance"));
  b.output.color = b
    .vec4(x, y, b.faceDirection(), b.fragmentDepth())
    .add(b.vec4(b.fragmentPixel(), 0, 1));
  const graph = b.graph(),
    gl = new GLSLNodeBuilder(null, renderer),
    wg = new WGSLNodeBuilder(null, renderer);
  const { vertex, fragment } = emitShaderGraphGlsl(graph),
    code = compact(emitShaderGraphWgsl(graph).code);
  gl.shaderStage = wg.shaderStage = "vertex";
  const type = gl.getTypeFromAttribute(
    new BufferAttribute(new Float32Array(9), 3),
  );
  gl.attributes.push(new NodeAttribute("position", type));
  wg.attributes.push(new NodeAttribute("position", type));
  expect(compact(vertex)).toContain(compact(gl.getAttributes("vertex")));
  expect(compact(vertex)).toContain(compact(gl.getVertexIndex()));
  expect(compact(vertex)).toContain(compact(gl.getInstanceIndex()));
  expect(wg.hasBuiltin("vertex_index", "attribute")).toBe(false);
  expect(code).toContain("=" + wg.getVertexIndex() + ";");
  expect(code).toContain("=" + wg.getInstanceIndex() + ";");
  expect(wg.hasBuiltin("vertex_index", "attribute")).toBe(true);
  expect(wg.getBuiltin("vertex_index", "vertexIndex", "u32", "attribute")).toBe(
    "vertexIndex",
  );
  for (const line of wg.getAttributes("vertex").split(","))
    expect(code).toContain(compact(line));
  gl.shaderStage = wg.shaderStage = "fragment";
  expect(fragment).toContain(gl.getFragCoord());
  expect(compact(fragment)).toContain(
    compact(gl.getTernary(gl.getFrontFacing(), "1.0", "-1.0")),
  );
  const facing = wg.getFrontFacing();
  const coord = wg.getFragCoord().split(".")[0];
  expect(code).toContain(compact(wg.getTernary("frontFacing", "1.0", "-1.0")));
  for (const line of wg.getBuiltins("fragment").split(",")) {
    expect(code).toContain(
      compact(line).replace(facing, "frontFacing").replace(coord, "position"),
    );
  }
  // The native graph exposes bottom-left pixel coordinates to both backends.
  expect(code).toContain(
    "vec2<f32>(input.position.x,node.params.z-input.position.y)",
  );
});
