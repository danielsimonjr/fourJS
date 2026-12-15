import { expect, it } from "vitest";
import * as T from "three/webgpu";
import { ivec2, ivec3 } from "three/tsl";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  freezeShaderGraph,
} from "@fourjs/materials";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";

const renderer = {
  backend: { utils: { getTextureSampleData: () => ({ primarySamples: 1 }) } },
  debug: { diagnostics: {} },
  hasFeature: () => false,
};
const compact = (s) => s.replaceAll(/\s+/g, "");

it("matches both r187 builders on offset sampling, gradients, mip selection and texel loads", () => {
  const b = new NodeMaterialBuilder();
  const uv = b.uv(),
    mip = b.uniform("mip", "float"),
    dx = b.uniform("dx", "vec2"),
    dy = b.uniform("dy", "vec2");
  const d = [-2, 3];
  const original = b.sampler("map", uv);
  const sample = original.offset(d);
  const calls = [
    sample,
    sample.bias(mip),
    sample.grad(dx, dy),
    original.level(mip).offset(d),
    b.loadTexel("map", uv, mip).offset(d),
    b.gatherTexture("map", uv, 2).offset(d),
  ];
  b.output.color = calls.reduce((a, v) => a.add(v));
  d[0] = 1;
  const graph = freezeShaderGraph(b.graph());
  expect(graph.nodes[original.nodeId]).not.toHaveProperty("offset");
  expect(graph.nodes[sample.nodeId].offset).toEqual([-2, 3]);
  expect(Object.isFrozen(graph.nodes[calls[2].nodeId].offset)).toBe(true);
  const gl = new T.GLSLNodeBuilder(null, renderer),
    wg = new T.WGSLNodeBuilder(null, renderer);
  const map = new T.Texture(),
    texture = new T.TextureNode(map);
  for (const backend of [gl, wg]) {
    backend.setShaderStage("fragment");
    backend.setBuildStage("generate");
    const delta = texture.generateOffset(backend, ivec2(-2, 3));
    const name = backend === gl ? "s_map" : "t_map";
    const coords = "n" + uv.nodeId,
      level = "n" + mip.nodeId;
    const code = compact(
      backend === gl
        ? emitShaderGraphGlsl(graph).fragment
        : emitShaderGraphWgsl(graph).code,
    );
    for (const snippet of [
      backend.generateTexture(map, name, coords, null, delta),
      backend.generateTextureLevel(map, name, coords, level, null, delta),
      backend.generateTextureBias(map, name, coords, level, null, delta),
      backend.generateTextureGrad(
        map,
        name,
        coords,
        ["n" + dx.nodeId, "n" + dy.nodeId],
        null,
        delta,
      ),
      backend.generateTextureLoad(
        map,
        name,
        (backend === gl ? "ivec2" : "vec2<i32>") + "(" + coords + ")",
        level,
        null,
        delta,
      ),
    ]) {
      expect(code).toContain(
        compact(snippet)
          .replace("t_map_sampler", "s_map")
          .replace("u32(" + level + ")", "i32(" + level + ")"),
      );
    }
  }
  map.dispose();
});

it("uses r187 signed three-axis storage coordinates without moving an array layer", () => {
  const b = new NodeMaterialBuilder();
  const volume = b.loadTexel("volume", [2, 1, 4], 1, "3d").offset([-2, 1, 1]);
  const array = b.loadTexel("layers", [2, 1, 4], 1, "array").offset([-2, 1]);
  const filtered = b.sampler("layers", [0.1, 0.5, 4], "array").offset([-2, 1]);
  b.output.color = volume.add(array).add(filtered);
  const graph = b.graph(),
    gl = compact(emitShaderGraphGlsl(graph).fragment),
    wg = compact(emitShaderGraphWgsl(graph).code);
  const backend = new T.WGSLNodeBuilder(null, renderer);
  backend.setShaderStage("compute");
  backend.setBuildStage("generate");
  const image = new T.Storage3DTexture(8, 8, 8);
  const texture = new T.StorageTexture3DNode(image);
  const delta = texture.generateOffset(backend, ivec3(-2, 1, 1));
  const addr = "vec3<i32>(n0)";
  const read = backend.generateStorageTextureLoad(
    image,
    "t_volume",
    addr,
    null,
    null,
    delta,
  );
  // r187 forwards gather before offset from TextureNode.generate. The narrower
  // storage override receives the null gather in its offset slot. Record this
  // mismatch separately from the explicit backend operation above.
  const routed = texture.generateSnippet(
    backend,
    "t_volume",
    addr,
    null,
    null,
    null,
    null,
    null,
    null,
    delta,
    null,
  );
  expect(compact(routed)).toBe("textureLoad(t_volume," + addr + ")");
  // Sampled views supply a mip argument. Storage bindings select the mip at bind time.
  expect(wg).toContain(compact(read).slice(0, -1) + ",i32(n1))");
  expect(gl).toContain(
    "texelFetchOffset(s_volume,ivec3(n0),int(n1),ivec3(-2,1,1))",
  );
  expect(wg).toContain(
    "textureLoad(t_layers,vec2<i32>(n4.xy)+vec2<i32>(-2,1),i32(n4.z),i32(n5))",
  );
  expect(wg).toContain("i32(round(n8.z)),vec2<i32>(-2,1))");
  expect(gl).toContain("textureOffset(s_layers,n8,ivec2(-2,1))");
  image.dispose();
});

it("refuses unsupported texture offsets and malformed graph literals before interpolation", () => {
  const b = new NodeMaterialBuilder();
  expect(() => b.constant(0).offset([1, 2])).toThrow(/texture sample/);
  b.output.color = b.sampler("map", b.uv()).offset([1, 1]).offset([-8, 7]);
  const graph = b.graph();
  expect(emitShaderGraphGlsl(graph).fragment).toContain("ivec2(-8, 7)");
  for (const offset of [
    [1],
    [1, 2, 3],
    [8, 0],
    [0, -9],
    [NaN, 0],
    [1, 0.5],
    [0, "x"],
    new Array(2),
    null,
    {},
  ]) {
    const nodes = graph.nodes.slice();
    nodes[graph.color] = { ...nodes[graph.color], offset };
    for (const emit of [emitShaderGraphGlsl, emitShaderGraphWgsl])
      expect(() => emit({ ...graph, nodes })).toThrow(/offset/i);
  }
  for (const dimension of ["cube", "3d"]) {
    const t = new NodeMaterialBuilder();
    t.output.color = t.sampler("map", [0, 1, 0], dimension).offset([1, 0]);
    expect(() => t.graph()).toThrow(/offset/i);
  }
  const screen = new ShaderGraphBuilder("screen");
  screen.output.color = screen.sampler("source").offset([0, 1]);
  expect(() => screen.graph()).toThrow(/offset/i);
});
