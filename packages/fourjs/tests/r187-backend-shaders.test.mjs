import { it, expect } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";

// The quoted snippets are what the three r187 GLSLNodeBuilder and WGSLNodeBuilder
// generate offline for the same operands.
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
  const coords = "n" + uv.nodeId,
    level = "n" + lev.nodeId,
    grad = "n" + dx.nodeId + ",n" + dy.nodeId;
  for (const snippet of [
    `texture( s_map, ${coords} )`,
    `textureLod( s_map, ${coords}, ${level} )`,
    `texture( s_map, ${coords}, ${level} )`,
    `textureGrad( s_map, ${coords}, ${grad} )`,
    `texelFetch( s_map, ivec2(${coords}), int( ${level} ) )`,
    `textureSize( s_map, int(${level}) )`,
  ])
    expect(fragment).toContain(compact(snippet));
  // r187 emits tsl_textureGather( 1, s_map, coords, ivec2(0), false ). The
  // native ES 3.0 helper takes the same operands in a different order.
  expect(fragment).toContain("gatherChannel(s_map," + coords + ",1)");
  for (const snippet of [
    `textureSample( t_map, t_map_sampler, ${coords} )`,
    `textureSampleLevel( t_map, t_map_sampler, ${coords}, ${level} )`,
    `textureSampleBias( t_map, t_map_sampler, ${coords}, ${level} )`,
    `textureSampleGrad( t_map, t_map_sampler, ${coords}, ${grad} )`,
    `textureGather( 1, t_map, t_map_sampler, ${coords})`,
    `textureLoad( t_map, vec2<i32>(${coords}), u32( ${level} ) )`,
    `textureDimensions( t_map, i32(${level}) )`,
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
  ["snorm", "Snorm", "2x16snorm"],
  ["unorm", "Unorm", "2x16unorm"],
  ["float16", "Half", "2x16float"],
])(
  "emits the r187 %s two-lane pack, unpack, bitcast and derivative",
  (_encoding, stem, wgslLayout) => {
    const b = new NodeMaterialBuilder();
    const uv = b.uv(),
      word = b.packed("pack" + stem + "2x16", uv);
    const pair = b.packed("unpack" + stem + "2x16", word),
      x = b.bitcast(word, "float");
    b.output.color = b.vec4(pair, x, b.unary("dFdx", x));
    const graph = b.graph();
    const { fragment } = emitShaderGraphGlsl(graph),
      { code } = emitShaderGraphWgsl(graph);
    for (const [operation, input, glsl, wgsl, type, wgslType] of [
      [word, uv, "pack" + stem + "2x16", "pack" + wgslLayout, "uint", "u32"],
      [
        pair,
        word,
        "unpack" + stem + "2x16",
        "unpack" + wgslLayout,
        "vec2",
        "vec2<f32>",
      ],
      [x, word, "uintBitsToFloat", "bitcast<f32>", "float", "f32"],
    ]) {
      const name = "n" + operation.nodeId,
        arg = "(n" + input.nodeId + ");";
      expect(fragment).toContain(type + " " + name + " = " + glsl + arg);
      expect(code).toContain(
        "let " + name + " : " + wgslType + " = " + wgsl + arg,
      );
    }
    const arg = "(n" + x.nodeId + ");";
    expect(fragment).toContain("dFdx" + arg);
    expect(code).toContain("dpdx" + arg);
  },
);

it("shares r187 indexed vertex and fragment-facing builtins across the two stage interfaces", () => {
  const b = new NodeMaterialBuilder();
  const x = b.packed("uintToFloat", b.meshIndex("vertex")),
    y = b.packed("uintToFloat", b.meshIndex("instance"));
  b.output.color = b
    .vec4(x, y, b.faceDirection(), b.fragmentDepth())
    .add(b.vec4(b.fragmentPixel(), 0, 1));
  const graph = b.graph();
  const { vertex, fragment } = emitShaderGraphGlsl(graph),
    code = compact(emitShaderGraphWgsl(graph).code);
  for (const line of [
    "layout( location = 0 ) in vec3 position;",
    "uint( gl_VertexID )",
    "uint( gl_InstanceID )",
  ])
    expect(compact(vertex)).toContain(compact(line));
  for (const line of [
    "= vertexIndex;",
    "= instanceIndex;",
    "@builtin( vertex_index ) vertexIndex : u32",
    "@builtin( instance_index ) instanceIndex : u32",
    "@location( 0 ) position : vec3<f32>",
  ])
    expect(code).toContain(compact(line));
  expect(fragment).toContain("gl_FragCoord.xy");
  expect(compact(fragment)).toContain(compact("gl_FrontFacing ? 1.0 : -1.0"));
  // r187 calls the two fragment inputs isFront and fragCoord.
  for (const line of [
    "select( -1.0, 1.0, frontFacing )",
    "@builtin( front_facing ) frontFacing : bool",
    "@builtin( position ) position : vec4<f32>",
  ])
    expect(code).toContain(compact(line));
  // The native graph exposes bottom-left pixel coordinates to both backends.
  expect(code).toContain(
    "vec2<f32>(input.position.x,node.params.z-input.position.y)",
  );
});

it.each([1, 5, 8])(
  "emits %i hardware clip distances on opted-in backends and retains the portable fallback",
  (count) => {
    const b = new NodeMaterialBuilder(),
      p = b.attribute("position");
    const distances = Array.from({ length: count }, (_, i) =>
      p.swizzle(i % 2 ? "y" : "x").add(i / 16),
    );
    b.output.color = b.vec4(1, 0, 0, 1);
    b.output.clipDistances = distances;
    const graph = b.graph();
    const { vertex, fragment, hardwareClipCount } = emitShaderGraphGlsl(
      graph,
      false,
      true,
    );
    const { code } = emitShaderGraphWgsl(graph, undefined, false, true, true);
    expect(hardwareClipCount).toBe(count);
    expect(vertex.split("\n")[1]).toBe(
      "#extension GL_ANGLE_clip_cull_distance : require",
    );
    expect(compact(vertex)).toContain(
      compact("out float gl_ClipDistance[ " + count + " ]"),
    );
    expect(code.split("\n")[0]).toBe("enable clip_distances;");
    expect(compact(code)).toContain(
      compact(
        "@builtin( clip_distances ) distances : array<f32, " + count + " >",
      ),
    );
    for (const [i, v] of distances.entries())
      expect(vertex).toContain(
        "gl_ClipDistance[" + i + "] = n" + v.nodeId + ";",
      );
    expect(code).toContain(
      "output.distances = array<f32, " +
        count +
        ">(" +
        distances.map((d) => "n" + d.nodeId).join(", ") +
        ");",
    );
    expect(fragment).not.toContain("v_clip");
    const fallback = emitShaderGraphGlsl(graph);
    expect(fallback.vertex).not.toContain("gl_ClipDistance");
    expect(fallback.fragment.match(/if \(any\(lessThan\(v_clip/g)).toHaveLength(
      Math.ceil(count / 4),
    );
  },
);

it("keeps sampler names valid across distinct r187 GLSL and WGSL keyword sets", () => {
  const b = new NodeMaterialBuilder();
  const uv = b.uv();
  b.output.color = b
    .sampler("for", uv)
    .add(b.sampler("float", uv))
    .add(b.sampler("var", uv));
  const graph = b.graph();
  const { fragment } = emitShaderGraphGlsl(graph);
  const { code } = emitShaderGraphWgsl(graph);
  // r187 reserves `for` in both languages, `float` in GLSL and `var` in WGSL.
  for (const name of ["for", "float", "var"]) {
    expect(fragment).toContain("uniform sampler2D s_" + name + ";");
    expect(code).toContain("var s_" + name + " : sampler;");
    expect(code).toContain("textureSample(t_" + name + ", s_" + name + ",");
  }
  expect(code).toContain("var output : VertexOutput;");
});
