import { expect, it } from "vitest";
import * as W from "three/webgpu";
import { vec3 } from "three/tsl";
import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  NodeMaterialObserver,
  StandardMaterial,
} from "@fourjs/materials";
import {
  RenderTarget,
  Texture,
  collectSceneLights,
  createSceneLights,
} from "@fourjs/render";
import { Scene, SpotLight } from "@fourjs/scene";
import { Color } from "../src/compat/basic.js";

function fixture() {
  const material = new W.MeshStandardMaterial();
  const geometry = new W.BufferGeometry();
  const object = new W.Mesh(geometry, material);
  const builder = { object, material, context: {} };
  const target = new W.RenderTarget(8, 8);
  const attributes = new Map();
  attributes.disposeVersion = 0;
  const renderObject = {
    object,
    geometry,
    material,
    scene: new W.Scene(),
    context: { width: 8, height: 8 },
    lightsNode: new W.LightsNode(),
    bundle: null,
    renderer: { getMRT: () => null, getRenderTarget: () => target },
    _geometries: { attributes },
    getVertexBuffers: () => Object.values(geometry.attributes),
    getIndex: () => geometry.index,
  };
  return {
    builder,
    renderObject,
    dispose: () => {
      target.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}

it("detects active UV controls and ignores dormant transforms in either mode", () => {
  const { builder, dispose } = fixture();
  const ref = new W.NodeMaterialObserver(builder);
  const texture = new W.Texture();
  const target = { map: texture };
  const observer = new NodeMaterialObserver();
  observer.observe(target);
  let previous = ref.getTextureTransformData(texture);
  for (const matrixAutoUpdate of [true, false]) {
    texture.matrixAutoUpdate = matrixAutoUpdate;
    for (const edit of [
      () => (texture.offset.x += 0.1),
      () => (texture.repeat.y += 0.1),
      () => texture.center.set(0.5, 0.5),
      () => (texture.rotation += 1),
      () => (texture.matrix.elements[6] += 1),
    ]) {
      edit();
      const refresh = !ref.equalsTextureTransform(previous, texture);
      expect(observer.observe(target).refresh).toBe(refresh);
      if (refresh) previous = ref.getTextureTransformData(texture);
    }
  }
  texture.dispose();
  dispose();
});

it("tracks native texture uploads, albedo edits and disposal in the same passes as r187", () => {
  const { builder, renderObject, dispose } = fixture();
  const ref = new W.NodeMaterialObserver(builder);
  const observer = new NodeMaterialObserver();
  const actual = new StandardMaterial();
  const image = new Texture({ width: 1, height: 1 });
  const map = new W.Texture();
  const { material } = renderObject;
  material.map = map;
  actual.map = image;
  expect(ref.firstInitialization(renderObject)).toBe(true);
  expect(ref.firstInitialization(renderObject)).toBe(false);
  const data = ref.getRenderObjectData(renderObject);
  const props = ref.getMaterialData(material);
  const texture = ref.getTextureData(map);
  let pass = 1;
  function compare(changed) {
    const report = observer.observe(actual, pass);
    expect(report.changed).toEqual(changed);
    expect(report.refresh).toBe(!ref.equals(renderObject, [], pass++));
    expect(data.materialVersion).toBe(props._version);
    expect(actual.baseColor.slice(0, 3)).toEqual(props.color.toArray());
  }
  compare([]);
  material.color.r = actual.baseColor[0] = 0.4;
  compare(["color"]);
  map.needsUpdate = true;
  image.markDirty();
  compare(["map"]);
  compare([]);
  map.dispose();
  image.dispose();
  compare(["map"]);
  expect(texture._version).toBe(1);
  material.map = actual.map = null;
  compare(["map"]);
  compare([]);
  actual.dispose();
  dispose();
});

it("tracks material refresh decisions on distinct frames, including removal and restoration", () => {
  const { builder, renderObject, dispose } = fixture();
  const ref = new W.NodeMaterialObserver(builder);
  const observer = new NodeMaterialObserver();
  const actual = { color: new Color(), opacity: 1 };
  const { renderer, material } = renderObject;
  const { FULL, SHARED, NONE } = W.RenderObjectRefreshType;
  const frame = { renderer, renderId: 1 };
  expect(ref.needsRefresh(renderObject, frame)).toBe(FULL);
  expect(observer.observe(actual, 1).refresh).toBe(false);
  expect(ref.needsRefresh(renderObject, frame)).toBe(SHARED);
  expect(ref.needsRefresh(renderObject, frame)).toBe(NONE);
  for (const edit of [
    () => (material.color.g = actual.color.g = 0.5),
    () => {
      delete material.opacity;
      delete actual.opacity;
    },
    () => {},
    () => (material.opacity = actual.opacity = 0.5),
    () => {},
  ]) {
    edit();
    const report = observer.observe(actual, ++frame.renderId);
    expect(ref.needsRefresh(renderObject, frame)).toBe(
      report.refresh ? FULL : SHARED,
    );
  }
  dispose();
});

it("matches the observer's node and skin flags for a material with a color graph", () => {
  const ref = new W.NodeMaterial();
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(1, 0, 0, 1);
  const material = b.build();
  const mesh = new W.SkinnedMesh(new W.BufferGeometry(), ref);
  const builder = { material: ref, object: mesh, context: {} };
  const probe = new W.NodeMaterialObserver(builder);
  expect(probe.containsNode(builder)).toBe(false);
  ref.colorNode = vec3(1, 0, 0);
  const expected = ref.setupObserver(builder);
  const observer = new NodeMaterialObserver({
    hasNode: material.kind === "node",
    isSkinnedMesh: true,
  });
  expect(probe.containsNode(builder)).toBe(observer.hasNode);
  expect(expected.hasNode).toBe(observer.hasNode);
  expect(expected.hasAnimation).toBe(observer.hasAnimation);
  expect(observer.refreshUniforms).toEqual(expected.refreshUniforms);
  mesh.geometry.dispose();
  ref.dispose();
  material.dispose();
});

it("matches resource revisions when the active output target changes size or geometry is disposed", () => {
  const { builder, renderObject, dispose } = fixture();
  const ref = new W.NodeMaterialObserver(builder);
  const target = ref.getOutputTarget(renderObject.renderer);
  const nativeTarget = new RenderTarget({ width: 8, height: 8 });
  const { context, geometry } = renderObject;
  const nativeGeometry = new BufferGeometry({ positions: new Float32Array(9) });
  const attr = new W.BufferAttribute(new Float32Array(3), 1);
  geometry.setAttribute("heat", attr);
  const nativeAttr = new BufferAttribute(new Float32Array(3), 1);
  nativeGeometry.setAttribute("heat", nativeAttr);
  const originalVersion = nativeGeometry.version;
  const geom = ref.getGeometryData(geometry);
  const data = ref.getOutputTargetData(target, context);
  expect(geom.attributes.heat.version).toBe(nativeAttr.version);
  expect(data._version).toBe(nativeTarget.version);
  context.width = 16;
  nativeTarget.resize(16, 8);
  expect(ref.getOutputTargetData(target, context)._version).toBe(
    nativeTarget.version,
  );
  attr.needsUpdate = true;
  nativeAttr.markDirty();
  expect(ref.getAttributesData(geometry.attributes).heat.version).toBe(
    nativeAttr.version,
  );
  geometry.dispose();
  nativeGeometry.dispose();
  expect(geom._version).toBe(nativeGeometry.version - originalVersion);
  nativeTarget.dispose();
  dispose();
});

it("selects only shadow casters and refreshes the spot shadow dimensions next frame", () => {
  const { builder, renderObject, dispose } = fixture();
  const ref = new W.NodeMaterialObserver(builder);
  const lights = [new W.SpotLight(), new W.SpotLight()];
  lights[0].castShadow = true;
  const scene = new Scene();
  const native = new SpotLight({ castShadow: true });
  scene.add(native, new SpotLight());
  renderObject.lightsNode.setLights(lights);
  let frame = 1;
  for (const size of [256, 512]) {
    lights[0].shadow.mapSize.set(size, size);
    native.shadow.mapSize = size;
    const atlas = collectSceneLights(scene, createSceneLights());
    const snapshot = ref.getLightsData(lights, []);
    expect(snapshot).toEqual([
      {
        shadowMapWidth: atlas.shadowMapSize,
        shadowMapHeight: atlas.shadowMapSize,
      },
    ]);
    expect(ref.getLights(renderObject.lightsNode, frame++)).toEqual(snapshot);
  }
  for (const light of lights) light.dispose();
  dispose();
});
