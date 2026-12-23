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
import {
  BLOCKER,
  DIRECTIONAL,
  POINT,
  TARGET_SIZE,
  expectedDirectionalPixel,
  expectedPointPixel,
  rowMaskEdges,
} from "./shader-shadow-nodes-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-shadow-nodes-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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

window.shadowNodesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  registerGlShadowAtlas();
  registerShadowPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });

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

  const readNative = async () => {
    resolveWorldTransforms(scene);
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    const pixels = new Float32Array(await native.readPixels(target));
    return Array.from({ length: TARGET_SIZE }, (_, px) =>
      Array.from(pixels.slice(px * 4, px * 4 + 4)),
    );
  };
  const measure = async (name, row, nativeParts) => {
    const quad = addQuad(nativeParts.material);
    const actual = await readNative();
    const reference = recorded(`${gpu ? "webgpu" : "webgl"} ${name}`);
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

    // Row: the default shadow constructor. r187 evaluates `shadow(light)` — the
    // factory with the light first and the light's own shadow by default — as
    // the receiver's fragment node; the mirror is the bound light's
    // shadow-visibility node at its default lookup.
    const defaultNative = nativeShadowMaterial(sun, {});
    trash.push(defaultNative.material);
    rows.push(
      await measure("shadow-default", { kind: "directional" }, defaultNative),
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
      ),
    );

    const displacedNative = nativeDisplacedShadowMaterial(sun);
    trash.push(displacedNative.material);
    rows.push(
      await measure(
        "shadow-displaced-lookup",
        { kind: "directional", displaced: 0.5 },
        displacedNative,
      ),
    );

    // Point rows: `pointShadow(light, shadow)`, light first, shadow second,
    // with r187's crisp radius-zero compare and the box blocker.
    scene.remove(sun, dirBlocker);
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
    const pointNative = nativeShadowMaterial(point, {});
    trash.push(pointNative.material);
    rows.push(await measure("point-default", { kind: "point" }, pointNative));

    point.position.x = 0.3;
    rows.push(
      await measure(
        "point-moved",
        { kind: "point", light: [0.3, 0, 2] },
        pointNative,
      ),
    );

    // Off-axis light: stored cube depth uses perspective view Z, not euclidean
    // length times maxAbs — the oracle and r187 must agree (see shadow-node-oracle.test.ts).
    const offAxis = [0.8, 0, 2.7];
    scene.remove(point, box);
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
    const offNative = nativeShadowMaterial(offPoint, {});
    trash.push(offNative.material);
    rows.push(
      await measure(
        "point-off-axis",
        { kind: "point", light: offAxis },
        offNative,
      ),
    );
  } finally {
    for (const item of trash) item.dispose();
    quadGeometry.dispose();
    target.dispose();
    native.dispose();
  }
  return rows;
};
document.body.dataset.shadowNodes = "ready";
