import { expect, it } from "vitest";
import {
  cloneNodeMaterial,
  NodeMaterialBuilder,
  StandardMaterial,
  ToonMaterial,
  UnlitMaterial,
  ShadowMaterial,
} from "@fourjs/materials";
import {
  Mesh,
  Texture,
  NullRenderer,
  beginShaderDrawUpdates,
  setShaderDrawHooks,
  buildRenderList,
} from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { parseThreeMaterial } from "../src/three-material.js";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function expectColor(actual, expected) {
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 6));
}

it("restores and copies the r187 material state into independent native records", () => {
  const settings = {
    opacity: 0.26,
    transparent: true,
    side: 1, // BackSide
    depthTest: false,
    depthWrite: false,
    colorWrite: false,
  };
  // The same settings read from an r187 Material after setValues and copy.
  const ref = reference("base copy");
  const native = new MeshBasicMaterial();
  native.setValues(settings);
  const copy = native.clone();
  native.opacity = 1;
  for (const field of Object.keys(settings))
    expect(copy[field]).toBe(ref[field]);
  // An r187 basic material document, and what fromJSON restores from it.
  const { document, loaded } = reference("basic");
  const material = parseThreeMaterial(document).material;
  expectColor(material.color, loaded.color);
  expect(material.opacity).toBe(loaded.opacity);
  expect(material.depthWrite).toBe(loaded.depthWrite);
  for (const item of [native, copy, material]) item.dispose();
});

it("preserves line tint, vertex color and dash state on copied r187 records", () => {
  const solid = reference("solid line");
  const dashed = reference("dashed line");
  for (const { document, copy: ref } of [solid, dashed]) {
    const asset = parseThreeMaterial(document);
    const copy = new UnlitMaterial(asset.material);
    asset.material.setColor(0, 0, 0);
    expectColor(copy.color, ref.color);
    expect(copy.vertexColors).toBe(ref.vertexColors);
    expect(copy.opacity).toBe(ref.opacity);
    if (ref === dashed.copy)
      expect(asset.lineDash).toEqual([ref.dashSize, ref.gapSize, ref.scale]);
    asset.material.dispose();
    copy.dispose();
  }
});

it("copies standard, physical and toon inputs and keeps shared image references", () => {
  const texture = new Texture({ width: 1, height: 1 });
  // The r187 copies keep the map, and the toon copy its gradient map, by reference.
  for (const [type, props] of [
    ["standard", ["roughness", "metalness"]],
    ["physical", ["clearcoat", "ior", "transmission"]],
    ["toon", []],
  ]) {
    const { document, copy: ref } = reference(type);
    const original = parseThreeMaterial(document, {
      resolveTexture: () => texture,
    }).material;
    const copy =
      type === "toon"
        ? new ToonMaterial(original)
        : new StandardMaterial(original);
    original.baseColor[0] = 0;
    expectColor(copy.baseColor, ref.color);
    expectColor(copy.emissive, ref.emissive);
    expect(copy.opacity).toBe(ref.opacity);
    expect(copy.map).toBe(original.map);
    expect(copy.map).toBe(texture);
    if (type === "toon") expect(copy.gradientMap).toBe(texture);
    for (const prop of props) expect(copy[prop]).toBe(ref[prop]);
    original.dispose();
    copy.dispose();
  }
  expect(texture.disposed).toBe(false);
  texture.dispose();
});

it("retains the producer's point size, sprite rotation, attenuation and shadow receiver settings", () => {
  const { document: point, copy: refPoint } = reference("points");
  const { document: sprite, copy: refSprite } = reference("sprite");
  const { document: shadow, copy: refShadow } = reference("shadow");
  const points = parseThreeMaterial(point).material;
  const billboards = parseThreeMaterial(sprite).material;
  const receiver = parseThreeMaterial(shadow).material;
  const shadowClone = new ShadowMaterial({
    color: receiver.color,
    opacity: receiver.opacity,
    depthWrite: receiver.depthWrite,
  });
  expect(points.size).toBe(refPoint.size);
  expectColor(points.baseColor, refPoint.color);
  expect(points.sizeAttenuation).toBe(refPoint.sizeAttenuation);
  expect(billboards.rotation).toBe(refSprite.rotation);
  expectColor(billboards.tint, refSprite.color);
  expect(billboards.sizeAttenuation).toBe(refSprite.sizeAttenuation);
  expectColor(shadowClone.color, refShadow.color);
  expect(shadowClone.depthWrite).toBe(refShadow.depthWrite);
  expect(shadowClone.opacity).toBe(refShadow.opacity);
  for (const item of [points, billboards, receiver, shadowClone])
    item.dispose();
});

it("copies graph-based materials with independent values and shared borrowed texture bindings", () => {
  const texture = new Texture({ width: 1, height: 1 });
  // Every r187 copy keeps its map or displacement map by reference.
  for (const type of [
    "depth",
    "distance",
    "normal",
    "matcap",
    "lambert",
    "phong",
  ]) {
    const { document, copy: ref } = reference(type);
    const original = parseThreeMaterial(document, {
      resolveTexture: () => texture,
    }).material;
    const clone = cloneNodeMaterial(original);
    expect(clone.graph).toBe(original.graph);
    if (ref.displacementScale) {
      original.setUniform("displacement", [0, 0]);
      expect([...clone.getUniform("displacement")]).toEqual([
        ref.displacementScale,
        ref.displacementBias,
      ]);
      expect(clone.getTexture("displacementMap")).toBe(texture);
    } else {
      expectColor(clone.getUniform("color"), ref.color);
      expectColor(clone.getUniform("emissive"), ref.emissive);
      expect(clone.getTexture("map")).toBe(texture);
    }
    if (type === "phong")
      expect(clone.getUniform("shininess")[0]).toBe(ref.shininess);
    if (type === "matcap") expectColor(clone.getUniform("tint"), ref.color);
    if (type === "normal")
      expect([...clone.getUniform("normalScale")]).toEqual(ref.normalScale);
    if (type === "depth") {
      expect(ref.depthPacking).toBe(3203); // RGDepthPacking
      expect(
        clone.graph.nodes[clone.graph.color].parts.filter(
          (i) => clone.graph.nodes[i].kind !== "constant",
        ),
      ).toHaveLength(2);
    }
    original.dispose();
    clone.dispose();
  }
  expect(texture.disposed).toBe(false);
  texture.dispose();
});

// RFC 0012 keeps runtime shader-source input outside the importer.
it("rejects r187 shader records after copy and deserialization", () => {
  // The document of a copied ShaderMaterial, and the same after fromJSON.
  const records = reference("shader");
  for (const record of records)
    expect(() => parseThreeMaterial(record)).toThrow(/type ShaderMaterial/);
});

// The stock r187 onBeforeCompile and onBeforeRender callbacks are empty, and
// customProgramCacheKey does not depend on opacity. Check the native typed
// per-draw alternative. Arbitrary source patches remain excluded.
it("preserves the stock material program key across draw-time value updates", () => {
  const scene = new Scene();
  const b = new NodeMaterialBuilder();
  b.output.color = b.uniform("tint", "vec4");
  const material = b.build();
  const geometry = planeGeometry();
  const mesh = new Mesh(geometry, material);
  scene.add(mesh);
  const renderer = new NullRenderer();
  const [item] = buildRenderList(scene, []);
  const view = createFullscreenViewport(new OrthographicCamera());
  const program = emitShaderGraphGlsl(material.graph);
  expect(material.opacity).toBe(1);
  setShaderDrawHooks(material, {
    beforeObject: ({ item }) => {
      item.material.opacity = 0.4;
    },
  });
  beginShaderDrawUpdates(renderer, scene).beforeDraw(item, view, 0);
  expect(material.opacity).toBe(0.4);
  expect(emitShaderGraphGlsl(material.graph).fragment).toBe(program.fragment);
  setShaderDrawHooks(material, null);
  for (const value of [material, geometry, renderer]) value.dispose();
});
