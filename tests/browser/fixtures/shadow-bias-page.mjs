import { Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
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
  SpotLight,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { pointShadow, shadow, vec4 } from "three/tsl";
import {
  ATLAS_DIRECTIONAL_ROWS,
  DIRECTIONAL,
  DIRECTIONAL_ROWS,
  PLANE,
  PLANE_MESH,
  POINT,
  POINT_ROWS,
  SPOT,
  SPOT_ROWS,
  TARGET_SIZE,
  expectedRow,
  rowMaskEdges,
  scaledRow,
} from "./shadow-bias-expected.mjs";

/**
 * The r187 shadow-bias comparison (#1454): non-zero `light.shadow.bias` and
 * `normalBias` on the directional, spot and point receiver paths, compared
 * against the r187 shadow-node arithmetic and a CPU oracle.
 *
 * The receiver on both engines is the shadow-visibility fragment output (the
 * fourJS `shaderShadowNode` mirror over a `ShaderLightBindings`), which
 * compiles through the same receiver chunks the built-in lit family calls —
 * `shadowFactor` on the single-map path, `sampleDirectionalCascade` and
 * `punctualShadowFactor` on the atlas path — so a row measures exactly the
 * chunk arithmetic this packet changes.
 *
 * The blocker is one tilted wall (`PLANE`) whose depth sweeps across the
 * receiver plane. The wall's caster maps hold its windowed depth per texel;
 * the shadow edge sits where the wall's depth equals the receiver's claimed
 * depth, so the raw addend `bias` (r187) and the old fourJS reading —
 * `bias * (far - near)` in view space, subtracted from the receiver — move
 * that edge to different receiver texels. The check asserts the engines match
 * the raw oracle and that the old reading's prediction differs outside the
 * tap-filter transition band.
 *
 * `gpu` selects fourJS's backend (the `webgpu` Playwright project passes
 * true). Both projects build the r187 side on `WebGPURenderer` — with
 * `forceWebGL` on the chromium project — because the rule under test is the
 * node `ShadowNode` / `PointShadowNode` arithmetic, not `WebGLShadowMap`'s.
 * The `dir-bias-positive-reversed` row renders the reference through a second
 * renderer constructed with `reversedDepthBuffer: true` (set before the first
 * render): r187 subtracts the bias in reversed space, so the world-space edge
 * must be unchanged. fourJS's shadow maps are always forward-windowed, so its
 * side of that row is the ordinary renderer; a backend without clip-control
 * keeps the reference forward and the row degenerates to a second forward
 * sample of the same edge.
 */

/** Invisible shadow casters: absent from the color pass, present in the maps. */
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

/** The fourJS shadow-visibility material for one bound light. */
function nativeShadowMaterial(light) {
  const b = new NodeMaterialBuilder();
  const binding = new ShaderLightBindings(b, light);
  const visibility = shaderShadowNode(b, binding, {});
  b.output.color = b.vec4(visibility, 0.5, 0.25, 1);
  const material = b.build();
  setShaderDrawHooks(material, {
    object: (context) => binding.update(context),
  });
  return { material, release: () => setShaderDrawHooks(material, null) };
}

/** The r187 shadow-node material for one row: `shadow(light)` — or
 * `pointShadow(light)` for point lights, light first. */
function referenceShadowMaterial(light) {
  const material = new T.MeshBasicNodeMaterial({ depthWrite: false });
  material.fragmentNode = vec4(
    light.isPointLight === true ? pointShadow(light) : shadow(light),
    0.5,
    0.25,
    1,
  );
  return material;
}

/** Builds the tilted wall caster for one engine (each engine gets its own geometry). */
function buildWall(native) {
  const width = PLANE_MESH.width;
  const height = PLANE.height;
  const mesh = native
    ? (() => {
        const geometry = planeGeometry({ width, height });
        const cast = new Mesh(geometry, nativeCasterMaterial());
        cast.castShadow = true;
        cast.rotation.setFromAxisAngle(
          new Vector3(0, 1, 0),
          PLANE_MESH.rotationY,
        );
        cast.position.set(PLANE_MESH.centerX, 0, PLANE_MESH.centerZ);
        return { mesh: cast, geometry };
      })()
    : (() => {
        const geometry = new T.PlaneGeometry(width, height);
        const cast = new T.Mesh(geometry, invisibleCaster());
        cast.castShadow = true;
        cast.rotation.y = PLANE_MESH.rotationY;
        cast.position.set(PLANE_MESH.centerX, 0, PLANE_MESH.centerZ);
        return { mesh: cast, geometry };
      })();
  return mesh;
}

/**
 * Builds one probe's scene pair. `kind` picks the light set: `single` is the
 * directional alone (the single-map receiver path), `atlas` adds a spot so
 * the frame's atlas is active and the directional receiver takes the cascade
 * tile branch while the spot rows take the punctual branch, and `point` is
 * the point light alone (the `getPointShadowDepthFn` path). The receiver's
 * material is a placeholder; the probe assigns one per row.
 */
function buildScenes(kind) {
  const scene = new Scene();
  const quadGeometry = planeGeometry({ width: 2, height: 2 });
  const placeholder = new UnlitMaterial({});
  const receiver = new Mesh(quadGeometry, placeholder);
  receiver.receiveShadow = true;
  scene.add(receiver);
  const wall = buildWall(true);
  scene.add(wall.mesh);

  const refScene = new T.Scene();
  const refQuad = new T.Mesh(new T.PlaneGeometry(2, 2));
  refQuad.receiveShadow = true;
  refScene.add(refQuad);
  const refWall = buildWall(false);
  refScene.add(refWall.mesh);

  const parts = {
    scene,
    receiver,
    quadGeometry,
    wall,
    refScene,
    refQuad,
    refWall,
  };
  if (kind === "point") {
    parts.light = new PointLight({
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
    parts.light.position.set(...POINT.normalLight);
    scene.add(parts.light);
    parts.refLight = new T.PointLight(new T.Color(1, 1, 1), Math.PI, 0, 2);
    parts.refLight.position.set(...POINT.normalLight);
    parts.refLight.castShadow = true;
    parts.refLight.shadow.mapSize.set(POINT.mapSize, POINT.mapSize);
    parts.refLight.shadow.radius = 0;
    parts.refLight.shadow.camera.near = POINT.near;
    parts.refLight.shadow.camera.far = POINT.far;
    refScene.add(parts.refLight);
    return parts;
  }
  parts.light = new DirectionalLight({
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
  parts.light.position.set(...DIRECTIONAL.position);
  scene.add(parts.light);
  parts.refLight = new T.DirectionalLight(new T.Color(1, 1, 1), Math.PI);
  parts.refLight.position.set(...DIRECTIONAL.position);
  parts.refLight.castShadow = true;
  parts.refLight.shadow.mapSize.set(DIRECTIONAL.mapSize, DIRECTIONAL.mapSize);
  parts.refLight.shadow.bias = 0;
  parts.refLight.shadow.normalBias = 0;
  Object.assign(parts.refLight.shadow.camera, {
    left: -DIRECTIONAL.extent,
    right: DIRECTIONAL.extent,
    top: DIRECTIONAL.extent,
    bottom: -DIRECTIONAL.extent,
    near: DIRECTIONAL.near,
    far: DIRECTIONAL.far,
  });
  parts.refLight.shadow.camera.updateProjectionMatrix();
  refScene.add(parts.refLight, parts.refLight.target);
  if (kind === "atlas") {
    parts.spot = new SpotLight({
      color: [1, 1, 1],
      intensity: 1,
      outerConeAngle: SPOT.angle,
      castShadow: true,
      shadow: {
        mapSize: SPOT.mapSize,
        near: SPOT.near,
        far: SPOT.far,
        bias: 0,
        normalBias: 0,
      },
    });
    parts.spot.position.set(...SPOT.position);
    scene.add(parts.spot);
    parts.refSpot = new T.SpotLight(new T.Color(1, 1, 1), Math.PI);
    parts.refSpot.position.set(...SPOT.position);
    parts.refSpot.angle = SPOT.angle;
    parts.refSpot.castShadow = true;
    parts.refSpot.shadow.mapSize.set(SPOT.mapSize, SPOT.mapSize);
    parts.refSpot.shadow.bias = 0;
    parts.refSpot.shadow.normalBias = 0;
    parts.refSpot.shadow.camera.near = SPOT.near;
    parts.refSpot.shadow.camera.far = SPOT.far;
    refScene.add(parts.refSpot, parts.refSpot.target);
  }
  return parts;
}

window.shadowBiasProbe = async (kind, gpu = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  if (!gpu) {
    registerShadowPipeline();
    registerGlShadowAtlas();
  }
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(TARGET_SIZE, 1);
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  ref.shadowMap.enabled = true;
  ref.shadowMap.type = T.BasicShadowMap;

  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const refCam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  refCam.position.z = 2;
  refCam.updateProjectionMatrix();

  const target = new RenderTarget({
    width: TARGET_SIZE,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(TARGET_SIZE, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;

  const parts = buildScenes(kind);

  // The reversed row's own reference renderer, camera, target and scene —
  // r187 render targets and scenes are per-renderer state.
  let reversedRef = null;
  let reversedParts = null;
  let reversedRt = null;
  let reversedCam = null;
  if (kind === "single") {
    reversedRef = new T.WebGPURenderer({
      canvas: document.createElement("canvas"),
      forceWebGL: !gpu,
      reversedDepthBuffer: true,
    });
    await reversedRef.init();
    reversedRef.outputColorSpace = T.LinearSRGBColorSpace;
    reversedRef.shadowMap.enabled = true;
    reversedRef.shadowMap.type = T.BasicShadowMap;
    reversedParts = buildScenes(kind);
    reversedRt = new T.RenderTarget(TARGET_SIZE, 1, { type: T.HalfFloatType });
    reversedRt.texture.colorSpace = T.NoColorSpace;
    reversedCam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    reversedCam.position.z = 2;
    reversedCam.updateProjectionMatrix();
  }

  const readNative = async () => {
    resolveWorldTransforms(parts.scene);
    native.render(
      parts.scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const pixels = new Float32Array(await native.readPixels(target));
    return Array.from({ length: TARGET_SIZE }, (_, px) =>
      Array.from(pixels.slice(px * 4, px * 4 + 4)),
    );
  };
  const readReference = async (renderer, scene, quad, material, rtIn) => {
    quad.material = material;
    renderer.setRenderTarget(rtIn);
    renderer.render(scene, renderer === reversedRef ? reversedCam : refCam);
    const bytes = await renderer.readRenderTargetPixelsAsync(
      rtIn,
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

  const rowsFor =
    kind === "single"
      ? DIRECTIONAL_ROWS
      : kind === "atlas"
        ? [...ATLAS_DIRECTIONAL_ROWS, ...SPOT_ROWS]
        : POINT_ROWS;

  const rows = [];
  const trash = [];
  // The placeholder receiver material from `buildScenes` is the first one the
  // loop disposes, so every fourJS material is released exactly once; the r187
  // reference materials collect in `trash`.
  let currentMaterial = parts.receiver.material;
  try {
    for (const row of rowsFor) {
      const light = row.kind === "spot" ? parts.spot : parts.light;
      const refLight = row.kind === "spot" ? parts.refSpot : parts.refLight;
      light.shadow.bias = row.bias;
      light.shadow.normalBias = row.normalBias;
      refLight.shadow.bias = row.bias;
      refLight.shadow.normalBias = row.normalBias;
      if (row.light) {
        parts.light.position.set(...row.light);
        parts.refLight.position.set(...row.light);
      }
      setShaderDrawHooks(currentMaterial, null);
      currentMaterial.dispose();
      const nativeParts = nativeShadowMaterial(light);
      currentMaterial = nativeParts.material;
      parts.receiver.material = nativeParts.material;
      const actual = await readNative();
      const referenceMaterial = referenceShadowMaterial(refLight);
      trash.push(referenceMaterial);
      const reference = await readReference(
        ref,
        parts.refScene,
        parts.refQuad,
        referenceMaterial,
        rt,
      );
      let reversed = null;
      if (row.reversed && reversedRef) {
        const reversedLight = reversedParts.refLight;
        reversedLight.shadow.bias = row.bias;
        reversedLight.shadow.normalBias = row.normalBias;
        const reversedMaterial = referenceShadowMaterial(reversedLight);
        reversed = {
          reference: await readReference(
            reversedRef,
            reversedParts.refScene,
            reversedParts.refQuad,
            reversedMaterial,
            reversedRt,
          ),
        };
      }
      rows.push({
        name: row.name,
        kind: row.kind,
        bias: row.bias,
        normalBias: row.normalBias,
        edges: rowMaskEdges(row.kind, row),
        actual,
        reference,
        expected: expectedRow(row.kind, row),
        scaled: scaledRow(row.kind, row),
        reversed,
      });
    }
  } finally {
    for (const item of trash) item.dispose();
    if (currentMaterial) {
      setShaderDrawHooks(currentMaterial, null);
      currentMaterial.dispose();
    }
    parts.wall.geometry.dispose();
    parts.quadGeometry.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
    if (reversedRef) {
      reversedParts.wall.geometry.dispose();
      reversedParts.quadGeometry.dispose();
      reversedRt.dispose();
      await reversedRef.dispose();
    }
  }
  return rows;
};

document.body.dataset.shadowBias = "ready";
