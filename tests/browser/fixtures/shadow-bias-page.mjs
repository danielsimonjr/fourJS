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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shadow-bias-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The r187 shadow-bias comparison (#1454): non-zero `light.shadow.bias` and
 * `normalBias` on the directional, spot and point receiver paths, compared
 * against recorded r187 shadow-node results and a CPU oracle.
 *
 * The receiver is the shadow-visibility fragment output (the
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
 * true). Both projects' r187 values were recorded on `WebGPURenderer` — with
 * `forceWebGL` on the chromium project — because the rule under test is the
 * node `ShadowNode` / `PointShadowNode` arithmetic, not `WebGLShadowMap`'s.
 * The `dir-bias-positive-reversed` row also has a reference recorded with
 * `reversedDepthBuffer: true` (set before the first render): r187 subtracts the bias in reversed space, so the world-space edge
 * must be unchanged. fourJS's shadow maps are always forward-windowed, so its
 * side of that row is the ordinary renderer; a backend without clip-control
 * keeps the reference forward and the row degenerates to a second forward
 * sample of the same edge.
 */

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

/** Builds the tilted wall caster. */
function buildWall() {
  const geometry = planeGeometry({
    width: PLANE_MESH.width,
    height: PLANE.height,
  });
  const mesh = new Mesh(geometry, nativeCasterMaterial());
  mesh.castShadow = true;
  mesh.rotation.setFromAxisAngle(new Vector3(0, 1, 0), PLANE_MESH.rotationY);
  mesh.position.set(PLANE_MESH.centerX, 0, PLANE_MESH.centerZ);
  return { mesh, geometry };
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
  const wall = buildWall();
  scene.add(wall.mesh);

  const parts = {
    scene,
    receiver,
    quadGeometry,
    wall,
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
  }
  return parts;
}

window.shadowBiasProbe = async (kind, gpu = false) => {
  const r187 = recorded.inOrder(`${kind} ${gpu ? "webgpu" : "webgl"}`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  if (!gpu) {
    registerShadowPipeline();
    registerGlShadowAtlas();
  }
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(TARGET_SIZE, 1);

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

  const target = new RenderTarget({
    width: TARGET_SIZE,
    height: 1,
    format: "rgba16float",
  });

  const parts = buildScenes(kind);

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

  const rowsFor =
    kind === "single"
      ? DIRECTIONAL_ROWS
      : kind === "atlas"
        ? [...ATLAS_DIRECTIONAL_ROWS, ...SPOT_ROWS]
        : POINT_ROWS;

  const rows = [];
  // The placeholder receiver material from `buildScenes` is the first one the
  // loop disposes, so every fourJS material is released exactly once.
  let currentMaterial = parts.receiver.material;
  try {
    for (const row of rowsFor) {
      const light = row.kind === "spot" ? parts.spot : parts.light;
      light.shadow.bias = row.bias;
      light.shadow.normalBias = row.normalBias;
      if (row.light) {
        parts.light.position.set(...row.light);
      }
      setShaderDrawHooks(currentMaterial, null);
      currentMaterial.dispose();
      const nativeParts = nativeShadowMaterial(light);
      currentMaterial = nativeParts.material;
      parts.receiver.material = nativeParts.material;
      const actual = await readNative();
      const reference = r187("reference");
      let reversed = null;
      if (row.reversed && kind === "single") {
        reversed = r187("reversed");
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
    if (currentMaterial) {
      setShaderDrawHooks(currentMaterial, null);
      currentMaterial.dispose();
    }
    parts.wall.geometry.dispose();
    parts.quadGeometry.dispose();
    target.dispose();
    native.dispose();
  }
  return rows;
};

document.body.dataset.shadowBias = "ready";
