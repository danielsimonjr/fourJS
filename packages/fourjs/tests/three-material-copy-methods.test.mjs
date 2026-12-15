import { expect, it } from "vitest";
import * as T from "three";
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

function expectColor(actual, reference) {
  reference.toArray().forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 6));
}

it("restores and copies the r187 material state into independent native records", () => {
  const base = new T.Material();
  const settings = {
    opacity: 0.26,
    transparent: true,
    side: T.BackSide,
    depthTest: false,
    depthWrite: false,
    colorWrite: false,
  };
  base.setValues(settings);
  const ref = new T.Material();
  ref.copy(base);
  const native = new MeshBasicMaterial();
  native.setValues(settings);
  const copy = native.clone();
  base.opacity = native.opacity = 1;
  for (const field of Object.keys(settings))
    expect(copy[field]).toBe(ref[field]);
  const doc = new T.MeshBasicMaterial({
    color: 0x8a7755,
    ...settings,
  }).toJSON();
  const loaded = new T.MeshBasicMaterial();
  loaded.fromJSON(doc, {});
  const material = parseThreeMaterial(doc).material;
  expectColor(material.color, loaded.color);
  expect(material.opacity).toBe(loaded.opacity);
  expect(material.depthWrite).toBe(loaded.depthWrite);
  for (const item of [native, copy, base, ref, material, loaded])
    item.dispose();
});

it("preserves line tint, vertex color and dash state on copied r187 records", () => {
  const base = new T.LineBasicMaterial({
    color: 0x225588,
    vertexColors: true,
    opacity: 0.4,
  });
  const solid = new T.LineBasicMaterial();
  solid.copy(base);
  const dash = new T.LineDashedMaterial({
    color: 0xaab531,
    dashSize: 3.5,
    gapSize: 0.25,
    scale: 0.7,
  });
  const dashed = new T.LineDashedMaterial();
  dashed.copy(dash);
  for (const [ref, source] of [
    [solid, base],
    [dashed, dash],
  ]) {
    const asset = parseThreeMaterial(source.toJSON());
    const copy = new UnlitMaterial(asset.material);
    source.color.setHex(0);
    asset.material.setColor(0, 0, 0);
    expectColor(copy.color, ref.color);
    expect(copy.vertexColors).toBe(ref.vertexColors);
    expect(copy.opacity).toBe(ref.opacity);
    if (ref === dashed)
      expect(asset.lineDash).toEqual([ref.dashSize, ref.gapSize, ref.scale]);
    source.dispose();
    ref.dispose();
    asset.material.dispose();
    copy.dispose();
  }
});

it("copies standard, physical and toon inputs and keeps shared image references", () => {
  const map = new T.DataTexture(new Uint8Array(4), 1, 1);
  const texture = new Texture({ width: 1, height: 1 });
  const options = {
    map,
    color: 0x375394,
    emissive: 0x1c3750,
    opacity: 0.46,
    transparent: true,
  };
  const standard = new T.MeshStandardMaterial({
    ...options,
    metalness: 0.3,
    roughness: 0.77,
  });
  const physical = new T.MeshPhysicalMaterial({
    ...options,
    ior: 1.45,
    clearcoat: 0.37,
    transmission: 0.12,
  });
  const toon = new T.MeshToonMaterial({ ...options, gradientMap: map });
  const s = new T.MeshStandardMaterial(),
    p = new T.MeshPhysicalMaterial(),
    t = new T.MeshToonMaterial();
  s.copy(standard);
  p.copy(physical);
  t.copy(toon);
  for (const [ref, source] of [
    [s, standard],
    [p, physical],
    [t, toon],
  ]) {
    const original = parseThreeMaterial(source.toJSON(), {
      resolveTexture: () => texture,
    }).material;
    const copy =
      ref === t ? new ToonMaterial(original) : new StandardMaterial(original);
    original.baseColor[0] = 0;
    source.color.setHex(0);
    expectColor(copy.baseColor, ref.color);
    expectColor(copy.emissive, ref.emissive);
    expect(copy.opacity).toBe(ref.opacity);
    expect(copy.map === original.map).toBe(ref.map === source.map);
    expect(copy.map).toBe(texture);
    if (ref === t)
      expect(copy.gradientMap === texture).toBe(ref.gradientMap === map);
    else
      for (const prop of ref === p
        ? ["clearcoat", "ior", "transmission"]
        : ["roughness", "metalness"])
        expect(copy[prop]).toBe(ref[prop]);
    original.dispose();
    copy.dispose();
    source.dispose();
    ref.dispose();
  }
  expect(texture.disposed).toBe(false);
  map.dispose();
  texture.dispose();
});

it("retains the producer's point size, sprite rotation, attenuation and shadow receiver settings", () => {
  const refPoint = new T.PointsMaterial(),
    refSprite = new T.SpriteMaterial(),
    refShadow = new T.ShadowMaterial();
  const point = new T.PointsMaterial({
    size: 3.25,
    color: 0x55aa11,
    sizeAttenuation: false,
  });
  const sprite = new T.SpriteMaterial({
    rotation: 0.55,
    color: 0xc53171,
    sizeAttenuation: false,
  });
  const shadow = new T.ShadowMaterial({
    color: 0x221122,
    opacity: 0.35,
    depthWrite: false,
  });
  refPoint.copy(point);
  refSprite.copy(sprite);
  refShadow.copy(shadow);
  const points = parseThreeMaterial(point.toJSON()).material;
  const billboards = parseThreeMaterial(sprite.toJSON()).material;
  const receiver = parseThreeMaterial(shadow.toJSON()).material;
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
  for (const item of [
    refPoint,
    refSprite,
    refShadow,
    point,
    sprite,
    shadow,
    points,
    billboards,
    receiver,
    shadowClone,
  ])
    item.dispose();
});

it("copies graph-based materials with independent values and shared borrowed texture bindings", () => {
  const map = new T.DataTexture(new Uint8Array(4), 1, 1),
    texture = new Texture({ width: 1, height: 1 });
  const displacement = {
    displacementMap: map,
    displacementScale: 1.75,
    displacementBias: -0.5,
  };
  const lighting = { map, color: 0x7ad328, emissive: 0x234500 };
  const depth = new T.MeshDepthMaterial({
    ...displacement,
    depthPacking: T.RGDepthPacking,
  });
  const distance = new T.MeshDistanceMaterial(displacement);
  const normal = new T.MeshNormalMaterial({
    ...displacement,
    normalMap: map,
    normalScale: new T.Vector2(0.25, 0.5),
  });
  const matcap = new T.MeshMatcapMaterial({ ...displacement, color: 0xe4ac80 });
  const lambert = new T.MeshLambertMaterial(lighting);
  const phong = new T.MeshPhongMaterial({ ...lighting, shininess: 44 });
  const d = new T.MeshDepthMaterial(),
    r = new T.MeshDistanceMaterial(),
    n = new T.MeshNormalMaterial(),
    m = new T.MeshMatcapMaterial(),
    l = new T.MeshLambertMaterial(),
    p = new T.MeshPhongMaterial();
  d.copy(depth);
  r.copy(distance);
  n.copy(normal);
  m.copy(matcap);
  l.copy(lambert);
  p.copy(phong);
  for (const [ref, source] of [
    [d, depth],
    [r, distance],
    [n, normal],
    [m, matcap],
    [l, lambert],
    [p, phong],
  ]) {
    const original = parseThreeMaterial(source.toJSON(), {
      resolveTexture: () => texture,
    }).material;
    const clone = cloneNodeMaterial(original);
    expect(clone.graph).toBe(original.graph);
    if (ref.displacementMap) {
      original.setUniform("displacement", [0, 0]);
      expect([...clone.getUniform("displacement")]).toEqual([
        ref.displacementScale,
        ref.displacementBias,
      ]);
      expect(clone.getTexture("displacementMap") === texture).toBe(
        ref.displacementMap === map,
      );
    } else {
      expectColor(clone.getUniform("color"), ref.color);
      expectColor(clone.getUniform("emissive"), ref.emissive);
      expect(clone.getTexture("map") === texture).toBe(ref.map === map);
    }
    if (ref === p) expect(clone.getUniform("shininess")[0]).toBe(ref.shininess);
    if (ref === m) expectColor(clone.getUniform("tint"), ref.color);
    if (ref === n)
      expect([...clone.getUniform("normalScale")]).toEqual(
        ref.normalScale.toArray(),
      );
    if (ref === d)
      expect(
        clone.graph.nodes[clone.graph.color].parts.filter(
          (i) => clone.graph.nodes[i].kind !== "constant",
        ),
      ).toHaveLength(ref.depthPacking === T.RGDepthPacking ? 2 : 4);
    original.dispose();
    clone.dispose();
    ref.dispose();
    source.dispose();
  }
  expect(texture.disposed).toBe(false);
  texture.dispose();
  map.dispose();
});

// RFC 0012 keeps runtime shader-source input outside the importer.
it("rejects r187 shader records after copy and deserialization", () => {
  const original = new T.ShaderMaterial({
    uniforms: { gain: { value: 0.12 } },
  });
  const copied = new T.ShaderMaterial(),
    restored = new T.ShaderMaterial();
  copied.copy(original);
  const doc = copied.toJSON();
  restored.fromJSON(doc, {});
  expect(restored.uniforms.gain.value).toBe(0.12);
  for (const record of [doc, restored.toJSON()])
    expect(() => parseThreeMaterial(record)).toThrow(/type ShaderMaterial/);
  original.dispose();
  copied.dispose();
  restored.dispose();
});

// The stock r187 callbacks are empty. Compare their default effect and the
// native typed per-draw alternative. Arbitrary source patches remain excluded.
it("preserves the stock material program key across draw-time value updates", () => {
  const ref = new T.Material();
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
  const key = ref.customProgramCacheKey();
  const program = emitShaderGraphGlsl(material.graph);
  const shader = {
    vertexShader: program.vertex,
    fragmentShader: program.fragment,
  };
  ref.onBeforeCompile(shader, null);
  expect(shader).toEqual({
    vertexShader: program.vertex,
    fragmentShader: program.fragment,
  });
  ref.onBeforeRender(null, null, null, null, null, null);
  expect(ref.opacity).toBe(material.opacity);
  setShaderDrawHooks(material, {
    beforeObject: ({ item }) => {
      item.material.opacity = 0.4;
    },
  });
  ref.onBeforeRender = function () {
    this.opacity = 0.4;
  };
  ref.onBeforeRender(null, null, null, null, null, null);
  beginShaderDrawUpdates(renderer, scene).beforeDraw(item, view, 0);
  expect(material.opacity).toBe(ref.opacity);
  expect(material.opacity).toBe(0.4);
  expect(ref.customProgramCacheKey() === key).toBe(
    emitShaderGraphGlsl(material.graph).fragment === program.fragment,
  );
  setShaderDrawHooks(material, null);
  for (const value of [ref, material, geometry, renderer]) value.dispose();
});
