import { Texture } from "@fourjs/render";
import {
  NodeMaterialBuilder,
  shaderMeshNormals,
  createSubsurfaceMaterial,
} from "@fourjs/materials";
import { expect, it } from "vitest";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { parseThreeMaterial } from "../src/three-material.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

/**
 * Each recording holds an r187 node material document, and values read from the
 * statements that the material's own setup methods emit in a GLSLNodeBuilder.
 */
const reference = recorded(import.meta.url);

it("installs node positions, vertex colors and both discard rules before opaque assignment", () => {
  // r187 assigns the node color times the vertex color to DiffuseColor, then
  // discards by cutoff, then by hash, then makes the output opaque.
  const { document, position, opacity, cutoff, tests, opaque } =
    reference("discard rules");
  const { material } = parseThreeMaterial(document);
  const graph = material.graph;
  const offset = graph.nodes[graph.positionOffset];
  expect(offset.op).toBe("subtract");
  expect(graph.nodes[offset.left].value).toEqual(position);
  expect(graph.nodes[offset.right].name).toBe("position");
  expect(material.reflection.attributes).toContain("color");
  expect(material.opacity).toBe(1);
  expect(
    graph.nodes.some((n) => n.kind === "constant" && n.value[0] === opacity),
  ).toBe(true);
  expect(graph.alphaDiscard.opaque).toBe(opaque);
  expect(graph.alphaDiscard.cutoff).toBe(cutoff);
  for (const shader of [
    emitShaderGraphGlsl(graph).fragment,
    emitShaderGraphWgsl(graph).code,
  ]) {
    const cutoff = shader.indexOf("if (alpha " + tests[0] + " 0.5)");
    const hash = shader.indexOf("if (alpha " + tests[1] + " hashThreshold(");
    expect(cutoff).toBeGreaterThan(-1);
    expect(hash).toBeGreaterThan(cutoff);
  }
  material.dispose();
});

it("preserves the opacity input for alpha testing, uses a smooth threshold only with coverage and retains sampled alpha", () => {
  const { document, opacity, smooth, opaque } = reference("alpha to coverage");
  const { material } = parseThreeMaterial(document);
  expect(material.graph.alphaDiscard.smooth).toBe(smooth);
  expect(material.graph.alphaDiscard.opaque).toBe(opaque);
  expect(emitShaderGraphGlsl(material.graph).fragment).toContain(
    "alpha = smoothstep(0.5",
  );
  expect(evaluateScreenGraph(material.graph, {}).at(-1)).toBeCloseTo(opacity);
  material.dispose();
});

it("keeps base and instance setup on the same unlit graph, with no extra lighting terms", () => {
  // `setups` holds the position and color of a base NodeMaterial after setup and
  // build, and of a NodeMaterialInstance after build. The base class adds no
  // variants, lighting model or lighting to the color.
  const { document, setups } = reference("unlit graph");
  const { material } = parseThreeMaterial(document);
  const { nodes, positionOffset } = material.graph;
  for (const { position, diffuse } of setups) {
    expect(nodes[nodes[positionOffset].left].value).toEqual(position);
    expect(
      nodes.some(
        (n) =>
          n.kind === "constant" && n.value.every((v, i) => v === diffuse[i]),
      ),
    ).toBe(true);
  }
  expect(nodes.some((n) => n.kind === "light")).toBe(false);
  material.dispose();
});

it("applies premultiplication to RGB after the pass-through fog stage", () => {
  // r187 setupFog returns the color unchanged, and setupOutput then multiplies
  // color.xyz by color.w.
  const { document, color } = reference("premultiplied output");
  const { material } = parseThreeMaterial(document);
  const rgba = evaluateScreenGraph(material.graph, {
    uniforms: { threeMaterialOpacity: material.opacity },
  });
  const [x, y, z, w] = color;
  expect(rgba).toEqual([x * w, y * w, z * w, w]);
  material.dispose();
});

it("builds the basic light map and AO product from independent channels without dimming coverage", () => {
  // r187 scales the ambient occlusion sample by
  // (sample - offset) * aoMapIntensity + bias, and the light map sample by
  // lightMapIntensity * factor. Both only change the color's rgb.
  const { document, aoMap, offset, intensity, bias, lights, lightScale } =
    reference("light map and ambient occlusion");
  const baked = new Texture({ width: 1, height: 1 }),
    mask = new Texture({ width: 1, height: 1 });
  const { material } = parseThreeMaterial(document, {
    resolveTexture: (id) => (id === aoMap ? mask : baked),
  });
  expect(material.reflection.textures).toHaveLength(lights);
  for (const occlusion of [0, 0.3, 1]) {
    const result = evaluateScreenGraph(material.graph, {
      uv: [0.5, 0.5],
      sample: (name) =>
        material.getTexture(name) === mask
          ? [occlusion, 0, 1, 1]
          : [1, 0.8, 0.6, 0],
    });
    const visibility = (occlusion - offset) * intensity + bias;
    const scale = visibility * lightScale;
    [0.5 * scale, 0.2 * scale, 0.6 * scale, 0.4].forEach((v, i) =>
      expect(result[i]).toBeCloseTo(v, 6),
    );
  }
  for (const value of [material, baked, mask]) value.dispose();
});

it("passes the configured environment and geometric normals to basic and Lambert lighting", () => {
  // `map` is the texture that the BasicEnvironmentNode from setupEnvironment
  // reads. The basic material uses the geometric normal with it.
  const native = new Texture({ width: 1, height: 1, dimension: "cube" });
  for (const source of [
    reference("basic environment"),
    reference("Lambert environment"),
  ]) {
    const { material } = parseThreeMaterial(source.document, {
      resolveTexture: (id) => (id === source.map ? native : undefined),
    });
    expect(material.getTexture("environmentMap")).toBe(native);
    expect(material.getUniform("refractionRatio")[0]).toBeCloseTo(
      source.refractionRatio,
    );
    expect(material.getUniform("reflectivity")[0]).toBeCloseTo(
      source.reflectivity,
    );
    expect(material.reflection.attributes).toContain("normal");
    expect(emitShaderGraphGlsl(material.graph).fragment).toContain("refract(");
    expect(emitShaderGraphWgsl(material.graph).code).toContain("refract(");
    material.dispose();
  }
  native.dispose();
});

it("selects the Phong lobe, shininess floor and specular input only on the specular family", () => {
  // `floor` is the node that keeps the Phong shininess above a minimum.
  const phong = reference("Phong variants");
  const lambert = reference("Lambert model");
  for (const { document, hasSpecular, floor, specular } of [phong, lambert]) {
    const { material } = parseThreeMaterial(document);
    expect(
      material.reflection.uniforms.some((u) => u.name === "shininess"),
    ).toBe(hasSpecular);
    if (hasSpecular) {
      expect(
        material.graph.nodes.some(
          (n) =>
            n.kind === "binary" &&
            n.op === floor.op &&
            material.graph.nodes[n.right].value?.[0] === floor.value,
        ),
      ).toBe(true);
      expect(material.getUniform("specular")).toEqual(
        new Float32Array(specular),
      );
    }
    material.dispose();
  }
});

it("derives physical dielectric reflectance from IOR and installs clearcoat variants only when active", () => {
  // `clearcoat` and `transmission` say which variants the r187 material installs.
  const standard = reference("standard");
  const physical = reference("physical");
  const plain = parseThreeMaterial(standard.document).material;
  const coated = parseThreeMaterial(physical.document).material;
  expect(plain.dielectricReflectance).toBe(standard.reflectance);
  expect(coated.ior).toBeCloseTo(physical.ior);
  expect(coated.dielectricReflectance).toBeCloseTo(
    ((physical.ior - 1) / (physical.ior + 1)) ** 2,
  );
  for (const [source, material] of [
    [standard, plain],
    [physical, coated],
  ]) {
    expect(material.metalness).toBe(source.metalness);
    expect(material.clearcoat).toBe(source.clearcoat);
    expect(material.transmission > 0).toBe(source.transmission);
  }
  // The normals that r187 setupNormal and setupClearcoatNormal pass on for
  // normalNode vec3(0, 0, 1) and clearcoatNormalNode vec3(0, 1, 0).
  const authored = reference("authored normals");
  const g = new NodeMaterialBuilder();
  const normals = shaderMeshNormals(g, {
    modelViewNormal: g.uniform("normalMatrix", "mat3"),
    viewMatrix: g.uniform("viewMatrix", "mat4"),
    viewPosition: g.attribute("position"),
    clearcoat: g.constant([0, 1, 0]),
    surface: g.constant([0, 0, 1]),
  });
  g.output.color = g.vec4(normals.clearcoat.add(normals.view), 1);
  expect(g.graph().nodes[normals.view.nodeId].value).toEqual(authored.surface);
  expect(g.graph().nodes[normals.clearcoat.nodeId].value).toEqual(
    authored.clearcoat,
  );
  for (const value of [plain, coated]) value.dispose();
});

it("matches matcap fallback gradient endpoints and sRGB-packed normal visualization", () => {
  // The two ends of the gradient that r187 draws without a matcap texture.
  const matcap = reference("matcap gradient");
  const normal = reference("normal colors");
  const grey = parseThreeMaterial(matcap.document).material;
  const rgb = parseThreeMaterial(normal.document).material;
  const constants = grey.graph.nodes
    .filter((n) => n.kind === "constant")
    .flatMap((n) => n.value);
  expect(constants).toContain(matcap.ends[0]);
  expect(
    constants.some((n) => Math.abs(n + matcap.ends[0] - matcap.ends[1]) < 1e-7),
  ).toBe(true);
  expect(rgb.opacity).toBe(normal.opacity);
  expect(
    rgb.graph.nodes.some((n) => n.kind === "binary" && n.op === "pow"),
  ).toBe(normal.sRGB);
  for (const value of [grey, rgb]) value.dispose();
});

it("selects toon ramp, shadow receiver and scattering inputs for the corresponding r187 lighting models", () => {
  // r187 gives the three materials ToonLightingModel, ShadowMaskModel (with a
  // shadowNode) and SSSLightingModel (with useSSS).
  const toon = reference("toon");
  const shadow = reference("shadow");
  const sss = reference("subsurface");
  const ramp = new Texture({ width: 2, height: 1 });
  const cell = parseThreeMaterial(toon, {
    resolveTexture: () => ramp,
  }).material;
  const receiver = parseThreeMaterial(shadow.document).material;
  const scatter = createSubsurfaceMaterial({
    thicknessColor: sss.thicknessColor,
  });
  expect(cell.gradientMap).toBe(ramp);
  expect(receiver.shadowOnly).toBe(shadow.shadowOnly);
  expect(receiver.opacity).toBe(shadow.opacity);
  expect(
    scatter.reflection.uniforms.some((u) => u.name === "thicknessColor"),
  ).toBe(sss.useSSS);
  for (const value of [cell, receiver, scatter, ramp]) value.dispose();
});
