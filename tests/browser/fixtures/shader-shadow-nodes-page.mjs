import { boxGeometry, planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  ShaderLightBindings,
  setShaderDrawHooks,
  shaderShadowNode,
} from "@fourjs/render";
import {
  registerGlShadowAtlas,
  registerNodeMaterialPipeline,
  registerShadowPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  DirectionalLight,
  OrthographicCamera,
  PointLight,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { pointShadow, positionWorld, shadow, vec3, vec4 } from "three/tsl";
import {
  BLOCKER,
  DIRECTIONAL,
  POINT,
  TARGET_SIZE,
  expectedDirectionalPixel,
  expectedPointPixel,
  rowMaskEdges,
} from "./shader-shadow-nodes-expected.mjs";

/**
 * Invisible shadow casters: they must vanish from the color pass (they sit
 * between the camera and the receiver) while still rasterizing into the shadow
 * maps, on both engines.
 */
const invisibleCaster = () =>
  new T.MeshBasicMaterial({
    shadowSide: T.DoubleSide,
    colorWrite: false,
    depthWrite: false,
  });

const nativeCasterMaterial = () =>
  new UnlitMaterial({
    shadowSide: "double",
    colorWrite: false,
    depthWrite: false,
  });

/** The fourJS shadow-visibility material for one binding and lookup variant. */
function nativeShadowMaterial(light, options) {
  const b = new NodeMaterialBuilder();
  const binding = new ShaderLightBindings(b, light);
  const visibility = shaderShadowNode(b, binding, options);
  b.output.color = b.vec4(visibility, 0.5, 0.25, 1);
  const material = b.build();
  setShaderDrawHooks(material, {
    object: (context) => binding.update(context),
  });
  return { material, release: () => setShaderDrawHooks(material, null) };
}

/** The displaced-lookup mirror: its position operand must come from the same builder. */
function nativeDisplacedShadowMaterial(light) {
  const b = new NodeMaterialBuilder();
  const binding = new ShaderLightBindings(b, light);
  const worldPos = b
    .modelMatrix()
    .multiply(b.vec4(b.attribute("position"), 1))
    .swizzle("xyz");
  const visibility = shaderShadowNode(b, binding, {
    position: worldPos.add(b.vec3(0.5, 0, 0)),
  });
  b.output.color = b.vec4(visibility, 0.5, 0.25, 1);
  const material = b.build();
  setShaderDrawHooks(material, {
    object: (context) => binding.update(context),
  });
  return { material, release: () => setShaderDrawHooks(material, null) };
}

/** The r187 shadow-node material for one row: `shadow(light, shadow)` or `pointShadow(light, shadow)`, light first. */
function referenceShadowMaterial(build) {
  const material = new T.MeshBasicNodeMaterial({ depthWrite: false });
  material.fragmentNode = vec4(build(), 0.5, 0.25, 1);
  return material;
}

window.shadowNodesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  registerGlShadowAtlas();
  registerShadowPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  ref.shadowMap.enabled = true;
  ref.shadowMap.type = T.BasicShadowMap;

  // fourJS scene: receiver quad first, then the active light and casters.
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const target = new RenderTarget({
    width: TARGET_SIZE,
    height: 1,
    format: "rgba16float",
  });
  const quadGeometry = planeGeometry({ width: 2, height: 2 });
  const quads = [];
  const addQuad = (material) => {
    const quad = new Mesh(quadGeometry, material);
    quad.receiveShadow = true;
    scene.add(quad);
    quads.push(quad);
    return quad;
  };

  // r187 scene.
  const refScene = new T.Scene();
  const refQuad = new T.Mesh(new T.PlaneGeometry(2, 2));
  refQuad.receiveShadow = true;
  refScene.add(refQuad);
  const refCam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  refCam.position.z = 2;
  const rt = new T.RenderTarget(TARGET_SIZE, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;

  const readNative = async () => {
    resolveWorldTransforms(scene);
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    const pixels = new Float32Array(await native.readPixels(target));
    return Array.from({ length: TARGET_SIZE }, (_, px) =>
      Array.from(pixels.slice(px * 4, px * 4 + 4)),
    );
  };
  const readReference = async () => {
    ref.setRenderTarget(rt);
    ref.render(refScene, refCam);
    const bytes = await ref.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      TARGET_SIZE,
      1,
    );
    return Array.from({ length: TARGET_SIZE }, (_, px) =>
      [0, 1, 2, 3].map((channel) =>
        T.DataUtils.fromHalfFloat(bytes[px * 4 + channel]),
      ),
    );
  };
  const measure = async (name, row, nativeParts, referenceMaterial) => {
    const quad = addQuad(nativeParts.material);
    const actual = await readNative();
    refQuad.material = referenceMaterial;
    const reference = await readReference();
    nativeParts.release();
    scene.remove(quad);
    const expected = Array.from({ length: TARGET_SIZE }, (_, px) =>
      row.kind === "point"
        ? expectedPointPixel(px, row)
        : expectedDirectionalPixel(px, row),
    );
    return {
      name,
      kind: row.kind,
      edges: rowMaskEdges(row),
      actual,
      reference,
      expected,
    };
  };

  const rows = [];
  const trash = [];
  try {
    // Directional scene: the sun and the half-plane blocker.
    const sun = new DirectionalLight({
      color: [1, 1, 1],
      castShadow: true,
      shadow: {
        mapSize: DIRECTIONAL.mapSize,
        extent: DIRECTIONAL.extent,
        near: DIRECTIONAL.near,
        far: DIRECTIONAL.far,
        bias: 0,
        normalBias: 0,
      },
    });
    sun.position.set(...DIRECTIONAL.position);
    scene.add(sun);
    const dirBlocker = new Mesh(
      planeGeometry({ width: BLOCKER.maxX - BLOCKER.minX, height: 2 }),
      nativeCasterMaterial(),
    );
    dirBlocker.castShadow = true;
    dirBlocker.position.set(
      (BLOCKER.minX + BLOCKER.maxX) / 2,
      0,
      DIRECTIONAL.position[2] - BLOCKER.distance,
    );
    scene.add(dirBlocker);
    const refSun = new T.DirectionalLight(new T.Color(1, 1, 1), Math.PI);
    refSun.position.set(...DIRECTIONAL.position);
    refSun.castShadow = true;
    refSun.shadow.mapSize.set(DIRECTIONAL.mapSize, DIRECTIONAL.mapSize);
    refSun.shadow.bias = 0;
    refSun.shadow.normalBias = 0;
    Object.assign(refSun.shadow.camera, {
      left: -DIRECTIONAL.extent,
      right: DIRECTIONAL.extent,
      top: DIRECTIONAL.extent,
      bottom: -DIRECTIONAL.extent,
      near: DIRECTIONAL.near,
      far: DIRECTIONAL.far,
    });
    refSun.shadow.camera.updateProjectionMatrix();
    refScene.add(refSun, refSun.target);
    const refBlocker = new T.Mesh(
      new T.PlaneGeometry(BLOCKER.maxX - BLOCKER.minX, 2),
      invisibleCaster(),
    );
    refBlocker.castShadow = true;
    refBlocker.position.set(
      (BLOCKER.minX + BLOCKER.maxX) / 2,
      0,
      DIRECTIONAL.position[2] - BLOCKER.distance,
    );
    refScene.add(refBlocker);

    // Row: the default shadow constructor. r187 evaluates `shadow(light)` — the
    // factory with the light first and the light's own shadow by default — as
    // the receiver's fragment node; the mirror is the bound light's
    // shadow-visibility node at its default lookup.
    const defaultNative = nativeShadowMaterial(sun, {});
    trash.push(defaultNative.material);
    rows.push(
      await measure(
        "shadow-default",
        { kind: "directional" },
        defaultNative,
        referenceShadowMaterial(() => shadow(refSun)),
      ),
    );

    // Row: the explicit shadow record. r187 receives the light's own shadow as
    // the second constructor argument, light first, and must behave exactly as
    // the default call; the host package checks pin that the constructor
    // stores that argument.
    rows.push(
      await measure(
        "shadow-explicit-record",
        { kind: "directional" },
        defaultNative,
        referenceShadowMaterial(() => shadow(refSun, refSun.shadow)),
      ),
    );

    // Row: the displaced lookup. r187 replaces the shadow position through the
    // material's receivedShadowPositionNode, which ShadowBaseNode assigns into
    // shadowPositionWorld; the mirror passes the displaced position operand.
    const displacedMaterial = referenceShadowMaterial(() => shadow(refSun));
    displacedMaterial.receivedShadowPositionNode = positionWorld.add(
      vec3(0.5, 0, 0),
    );
    trash.push(displacedMaterial);
    const displacedNative = nativeDisplacedShadowMaterial(sun);
    trash.push(displacedNative.material);
    rows.push(
      await measure(
        "shadow-displaced-lookup",
        { kind: "directional", displaced: 0.5 },
        displacedNative,
        displacedMaterial,
      ),
    );

    // Point rows: `pointShadow(light, shadow)`, light first, shadow second,
    // with r187's crisp radius-zero compare and the box blocker.
    scene.remove(sun, dirBlocker);
    refScene.remove(refSun, refSun.target, refBlocker);
    const point = new PointLight({
      color: [1, 1, 1],
      intensity: 1,
      castShadow: true,
      shadow: {
        mapSize: POINT.mapSize,
        near: POINT.near,
        far: POINT.far,
        bias: 0,
        normalBias: 0,
      },
    });
    point.position.set(...POINT.position);
    scene.add(point);
    const box = new Mesh(
      boxGeometry({ width: 2, height: 4, depth: 0.4 }),
      nativeCasterMaterial(),
    );
    box.castShadow = true;
    box.position.set(-1.2, 0, 1.0);
    scene.add(box);
    const refPoint = new T.PointLight(new T.Color(1, 1, 1), Math.PI, 0, 2);
    refPoint.position.set(...POINT.position);
    refPoint.castShadow = true;
    refPoint.shadow.mapSize.set(POINT.mapSize, POINT.mapSize);
    refPoint.shadow.bias = 0;
    refPoint.shadow.normalBias = 0;
    refPoint.shadow.radius = 0;
    refPoint.shadow.camera.near = POINT.near;
    refPoint.shadow.camera.far = POINT.far;
    refScene.add(refPoint);
    const refBox = new T.Mesh(new T.BoxGeometry(2, 4, 0.4), invisibleCaster());
    refBox.castShadow = true;
    refBox.position.set(-1.2, 0, 1.0);
    refScene.add(refBox);
    const pointNative = nativeShadowMaterial(point, {});
    trash.push(pointNative.material);
    const pointReference = referenceShadowMaterial(() =>
      pointShadow(refPoint, refPoint.shadow),
    );
    trash.push(pointReference);
    rows.push(
      await measure(
        "point-default",
        { kind: "point" },
        pointNative,
        pointReference,
      ),
    );

    point.position.x = 0.3;
    refPoint.position.x = 0.3;
    rows.push(
      await measure(
        "point-moved",
        { kind: "point", light: [0.3, 0, 2] },
        pointNative,
        pointReference,
      ),
    );

    // Off-axis light: stored cube depth uses perspective view Z, not euclidean
    // length times maxAbs — the oracle and r187 must agree (see shadow-node-oracle.test.ts).
    const offAxis = [0.8, 0, 2.7];
    scene.remove(point, box);
    refScene.remove(refPoint, refBox);
    const offPoint = new PointLight({
      color: [1, 1, 1],
      intensity: 1,
      castShadow: true,
      shadow: {
        mapSize: POINT.mapSize,
        near: POINT.near,
        far: POINT.far,
        bias: 0,
        normalBias: 0,
      },
    });
    offPoint.position.set(...offAxis);
    scene.add(offPoint);
    const offBox = new Mesh(
      boxGeometry({ width: 2, height: 4, depth: 0.4 }),
      nativeCasterMaterial(),
    );
    offBox.castShadow = true;
    offBox.position.set(-1.2, 0, 1.0);
    scene.add(offBox);
    const refOffPoint = new T.PointLight(new T.Color(1, 1, 1), Math.PI, 0, 2);
    refOffPoint.position.set(...offAxis);
    refOffPoint.castShadow = true;
    refOffPoint.shadow.mapSize.set(POINT.mapSize, POINT.mapSize);
    refOffPoint.shadow.bias = 0;
    refOffPoint.shadow.normalBias = 0;
    refOffPoint.shadow.radius = 0;
    refOffPoint.shadow.camera.near = POINT.near;
    refOffPoint.shadow.camera.far = POINT.far;
    refScene.add(refOffPoint);
    const refOffBox = new T.Mesh(
      new T.BoxGeometry(2, 4, 0.4),
      invisibleCaster(),
    );
    refOffBox.castShadow = true;
    refOffBox.position.set(-1.2, 0, 1.0);
    refScene.add(refOffBox);
    const offNative = nativeShadowMaterial(offPoint, {});
    trash.push(offNative.material);
    const offReference = referenceShadowMaterial(() =>
      pointShadow(refOffPoint, refOffPoint.shadow),
    );
    trash.push(offReference);
    rows.push(
      await measure(
        "point-off-axis",
        { kind: "point", light: offAxis },
        offNative,
        offReference,
      ),
    );
  } finally {
    for (const item of trash) item.dispose();
    quadGeometry.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
  return rows;
};
document.body.dataset.shadowNodes = "ready";
