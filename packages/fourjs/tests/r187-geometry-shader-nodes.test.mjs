import { expect, it } from "vitest";
import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder as Builder,
  shaderVolumeNormal,
  ShaderRangeNode,
  applyShaderClipping,
} from "@fourjs/materials";
import { emitShaderGraphWgsl as wgsl } from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches the per-object RangeNode seed, instance stride, PCG lanes and constant-bound types", () => {
  for (const [low, high] of [
    [0.125, 0.75],
    [0.25, [1, 2, 3]],
    [
      [1, 2, 3, 4],
      [4, 5, 6, 7],
    ],
  ]) {
    // The seed combines the r187 object id and the node's salt.
    const ref = reference(`RangeNode ${JSON.stringify([low, high])}`);
    const { seed } = ref;
    const g = new Builder();
    const range = new ShaderRangeNode(low, high, { seed });
    expect(range.getVectorLength(g)).toBe(ref.vectorLength);
    const value = range.build(g);
    expect(g.typeOf(value)).toBe(ref.type);
    g.output.color =
      g.typeOf(value) === "vec4"
        ? value
        : g.vec4(
            g.typeOf(value) === "float" ? g.vec3(value, value, value) : value,
            1,
          );
    const graph = g.graph(),
      native = wgsl(graph).code;
    expect(native).toContain("instance_index");
    const stride = graph.nodes.find(
      (n) => n.op === "multiply" && graph.nodes[n.left].kind === "meshIndex",
    );
    expect(graph.nodes[stride.left].scope).toBe("instance");
    expect(graph.nodes[stride.right].value).toEqual([4]);
    const start = graph.nodes.find(
      (n) => n.op === "add" && graph.nodes[n.left] === stride,
    );
    expect(graph.nodes[start.right].value).toEqual([seed]);
    expect(
      graph.nodes
        .filter((n) => n.op === "add" && graph.nodes[n.left] === start)
        .map((n) => graph.nodes[n.right].value[0]),
    ).toEqual([0, 1, 2, 3]);
    // PCG multipliers of the r187 shader.
    for (const constant of ["747796405u", "2891336453u", "277803737u"]) {
      expect(native.split(constant)).toHaveLength(5);
    }
    expect(native).toContain("mix(");
  }
  const g = new Builder();
  expect(() =>
    new ShaderRangeNode(g.uniform("lower", "float"), 2).build(g),
  ).toThrow(/constant/i);
});

it("binds typed or raw vertex data, preserves instance rates and lowers flat and centroid varyings across stages", () => {
  for (const instanced of [true, false]) {
    const values = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const mode = instanced ? "flat" : "centroid";
    const interpolation = instanced
      ? ["flat", "either"]
      : ["perspective", "centroid"];
    const geometry = new BufferGeometry({ positions: new Float32Array(9) });
    const rate = instanced ? "instance" : "vertex";
    const attribute = new BufferAttribute(values, 3, false, rate);
    geometry.setAttribute("shade", attribute);
    const g = new Builder();
    const sourceNode = g.customAttribute("shade", "vec3", rate);
    g.output.color = g.vec4(g.interpolate(sourceNode, mode), 1);
    const material = g.build();
    try {
      // r187 binds the same three floats per element as a vec3 attribute, at
      // instance rate for the raw instanced array.
      expect(g.typeOf(sourceNode)).toBe("vec3");
      expect(geometry.getAttribute("shade")).toBe(attribute);
      expect(attribute.itemSize).toBe(3);
      expect(material.reflection.customAttributes).toEqual([
        { name: "shade", type: "vec3", rate },
      ]);
      const qualifier = "@interpolate(" + interpolation.join(",") + ")";
      expect(wgsl(g.graph()).code.replaceAll(/\s/g, "")).toContain(qualifier);
    } finally {
      material.dispose();
      geometry.dispose();
    }
  }
});

it("matches 3D sample coordinates, integer offsets and boundary-aware six-tap volume normals", () => {
  const offset = [1, -1, 2],
    base = [0, 2, 1];
  // Texture3DNode.normal samples six neighbours. `vectors` are its sample
  // offsets, `faces` the normals it returns at the volume boundary, and
  // `operands` the coordinate and offset of a texel load.
  const ref = reference("Texture3DNode");
  const g = new Builder(),
    uv = g.uniform("point", "vec3");
  const normal = shaderVolumeNormal(g, "volume", uv);
  const center = g.sampler("volume", undefined, "3d");
  g.output.color = g.vec4(normal, center.swizzle("x"));
  const graph = g.graph(),
    nodes = graph.nodes;
  const sample = nodes[center.nodeId];
  expect("texture" + sample.dimension.toUpperCase()).toBe(ref.inputType);
  expect(nodes[sample.uv].value).toEqual(ref.defaultUv);
  const taps = nodes.filter((n) => n.kind === "texture" && n !== sample);
  expect(taps).toHaveLength(6);
  const deltas = taps.map((tap) => {
    const shift = nodes[tap.uv];
    expect(shift.left).toBe(uv.nodeId);
    return nodes[shift.right].value.map((v) =>
      shift.op === "subtract" && v ? -v : v,
    );
  });
  expect(deltas).toEqual(ref.vectors);
  const code = wgsl(graph).code;
  for (const part of ["texture_3d<f32>", "normalize(", "0.0001", "0.9999"])
    expect(code).toContain(part);
  const nativeFaces = nodes
    .filter((n) => n.op === "choose")
    .reverse()
    .map((n) => nodes[n.inputs[1]].value);
  expect(nativeFaces).toHaveLength(6);
  expect(nativeFaces).toEqual(ref.faces);
  const h = new Builder();
  h.output.color = h.loadTexel("volume", base, 0, "3d").offset(offset);
  const load = h.graph(),
    coords = load.nodes[load.nodes[load.color].uv];
  expect(coords.kind).toBe("constant");
  expect([coords.value, load.nodes[load.color].offset]).toEqual(ref.operands);
  expect(wgsl(load).code).toContain(
    "textureLoad(t_volume, vec3<i32>(n0) + vec3<i32>(1, -1, 2),",
  );
});

it("compiles union and intersection clipping for fragment discard, alpha coverage and vertex distances", () => {
  const unionPlanes = [[1, 0, 0, 0.75]],
    intersectionPlanes = [[0, 1, 0, 0.25]];
  // r187 clip uniforms encode dot(position,xyz) > w. Native signed
  // distances instead keep points when dot(position,normal)+constant >= 0.
  const plane = ([x, y, z, w]) => [-x, -y, -z, w];
  for (const mode of ["fragment", "alpha", "hardware"]) {
    // Hardware distances and occurrences of the smoothing calls in the r187
    // shaders for this mode.
    const ref = reference(`${mode} clipping`);
    const g = new Builder();
    g.output.color = g.constant([1, 1, 1, 1]);
    applyShaderClipping(g, g.attribute("position"), {
      mode,
      union: unionPlanes.map(plane),
      intersection: intersectionPlanes.map(plane),
    });
    const graph = g.graph();
    const code = wgsl(graph, undefined, false, true, true).code;
    expect(Boolean(graph.clipDistances)).toBe(ref.hardware);
    expect(code.includes("@builtin(clip_distances)")).toBe(ref.builtin);
    expect(code).toContain("discard;");
    for (const op of ["fwidth(", "smoothstep("]) {
      expect(code.split(op).length - 1).toBe(ref[op]);
      expect(ref[op] > 0).toBe(mode === "alpha");
    }
    const distances = graph.nodes.filter((n) => n.op === "dot");
    expect(distances).toHaveLength(2);
    // Recover the baked native plane equations and compare their signs
    // with the r187 plane tests, including points exactly on each boundary.
    const planes = [...unionPlanes, ...intersectionPlanes];
    for (const [i, dot] of distances.entries()) {
      const normal = graph.nodes[dot.right].value;
      const p = planes[i];
      for (const point of [
        [0, 0, 0],
        [0.75, 0.25, 0],
        [0.9, 0.4, 0],
      ]) {
        const dot3 = (a) => a[0] * point[0] + a[1] * point[1] + a[2] * point[2];
        expect(dot3(normal) + normal[3]).toBeCloseTo(p[3] - dot3(p), 12);
      }
    }
    expect(graph.nodes.filter((n) => n.op === ">=")).toHaveLength(
      mode === "hardware" ? 1 : mode === "alpha" ? 0 : 2,
    );
    if (mode === "alpha") {
      expect(graph.nodes[graph.color].parts.at(-1)).toBe(graph.coverage);
    } else if (mode === "hardware") {
      expect(graph.nodes[graph.clipDistances[0]]).toBe(distances[0]);
    }
  }
});
