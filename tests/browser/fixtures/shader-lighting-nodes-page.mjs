import {
  lights as fourLights,
  setShaderDrawHooks,
  shaderLightingContext,
  ShaderAONode,
  ShaderIrradianceNode,
  ShaderLightingNode,
} from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  PointLight,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  AONode,
  IrradianceNode,
  LightingNode,
  lightingContext,
  lights,
  mix,
  normalView,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import {
  BACKDROP_HIGH,
  BACKDROP_LOW,
  IRRADIANCE,
  LIGHT_A,
  LIGHT_B,
  SAMPLE_PIXEL_XS,
  TARGET_SIZE,
  expectedLightingPixel,
} from "./shader-lighting-nodes-expected.mjs";

// The r187 probe model and its fourJS mirror implement the same two terms: the
// direct term is Lambert against the quad's normal (a camera-facing quad has
// view normal (0, 0, 1), so r187's normalView dot and the fourJS world-normal
// dot agree), and the indirect term adds the context irradiance scaled by the
// context ambient occlusion.
class ProbeLightingModel extends T.LightingModel {
  direct({ lightColor, lightDirection, reflectedLight }) {
    reflectedLight.directDiffuse.addAssign(
      lightColor.mul(lightDirection.dot(normalView).max(0)),
    );
  }
  indirect(builder) {
    const { irradiance, ambientOcclusion, reflectedLight } = builder.context;
    reflectedLight.indirectDiffuse.addAssign(irradiance);
    reflectedLight.indirectDiffuse.mulAssign(ambientOcclusion);
  }
}

const PROBE_MODEL = new ProbeLightingModel();

/** Builds the r187-side point light for one mirror light. */
function referenceLight(light) {
  const ref = new T.PointLight(
    new T.Color(...light.color),
    light.threeIntensity,
    light.range,
    light.decay,
  );
  ref.position.set(...light.position);
  return ref;
}

/** Builds the fourJS-side point light; engine intensity is three intensity over pi. */
function nativeLight(light) {
  const point = new PointLight({
    color: light.color,
    intensity: light.threeIntensity / Math.PI,
    range: light.range,
    decay: light.decay,
  });
  point.position.set(...light.position);
  return point;
}

/** The fourJS probe model, shaped like r187's hooks over the mirror's term handles. */
function nativeProbeModel(builder) {
  const worldNormal = builder
    .attribute("normal")
    .transformDirection(builder.modelMatrix())
    .normalize();
  return {
    direct: ({ lightColor, lightDirection, reflectedLight }) => {
      reflectedLight.directDiffuse.add(
        lightColor.multiply(lightDirection.dot(worldNormal).max(0)),
      );
    },
    indirect: (context) => {
      context.reflectedLight.indirectDiffuse.add(context.irradiance.value);
      context.reflectedLight.indirectDiffuse.multiply(
        context.ambientOcclusion.value,
      );
    },
  };
}

/**
 * Builds the native lighting context for one row's authored shape. `lights`
 * lists the bound fourJS light objects; the AO, irradiance and backdrop
 * operands are the same viewport-sweeping expressions the r187 side authors
 * with `uv().x` and constants.
 */
function nativeRow(lightsList, plan) {
  const b = new NodeMaterialBuilder();
  const ao = b.uv().swizzle("x");
  const irradiance = b.vec3(...IRRADIANCE);
  const backdrop = b.vec3(
    b.constant(BACKDROP_LOW[0]).mix(b.constant(BACKDROP_HIGH[0]), ao),
    b.constant(BACKDROP_LOW[1]).mix(b.constant(BACKDROP_HIGH[1]), ao),
    b.constant(BACKDROP_LOW[2]).mix(b.constant(BACKDROP_HIGH[2]), ao),
  );
  const contributions = plan.materialLightings
    ? [
        ...(plan.baseLighting ? [new ShaderLightingNode()] : []),
        new ShaderAONode(ao),
        new ShaderIrradianceNode(irradiance),
      ]
    : [];
  const context = shaderLightingContext(
    b,
    fourLights(lightsList),
    nativeProbeModel(b),
    contributions,
    plan.backdrop ? backdrop : null,
    plan.backdrop ? ao : null,
  );
  b.output.color = b.vec4(context.outgoing, 1);
  return { material: b.build(), bindings: context.bindings };
}

/** Builds the r187 lighting context for the same row shape. */
function referenceRow(refLightsList, plan) {
  const ao = uv().x;
  const irradiance = vec3(...IRRADIANCE);
  const backdrop = vec3(
    mix(BACKDROP_LOW[0], BACKDROP_HIGH[0], ao),
    mix(BACKDROP_LOW[1], BACKDROP_HIGH[1], ao),
    mix(BACKDROP_LOW[2], BACKDROP_HIGH[2], ao),
  );
  const material = new T.MeshBasicNodeMaterial({ depthWrite: false });
  material.fragmentNode = vec4(
    lightingContext(
      lights(refLightsList),
      PROBE_MODEL,
      plan.materialLightings
        ? [
            ...(plan.baseLighting ? [new LightingNode()] : []),
            new AONode(ao),
            new IrradianceNode(irradiance),
          ]
        : [],
      plan.backdrop ? backdrop : null,
      plan.backdrop ? ao : null,
    ),
    1,
  );
  return material;
}

/** Draws one native row and returns the four sampled RGBA texels. */
async function runNativeRow(native, scene, mesh, camera, target, built) {
  mesh.material = built.material;
  setShaderDrawHooks(built.material, {
    object: (context) => {
      for (const binding of built.bindings) binding.update(context);
    },
  });
  try {
    resolveWorldTransforms(scene);
    // Render twice: a backend can apply a moved light's per-frame uniforms one
    // render late, so the first render flushes the update and the second is
    // the measured one.
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    const pixels = new Float32Array(await native.readPixels(target));
    return SAMPLE_PIXEL_XS.map((px) =>
      Array.from(pixels.slice(px * 4, px * 4 + 4)),
    );
  } finally {
    setShaderDrawHooks(built.material, null);
  }
}

/** Draws one r187 row and returns the four sampled RGBA texels. */
async function runReferenceRow(ref, quadScene, quad, quadCamera, rt, material) {
  quad.material = material;
  ref.setRenderTarget(rt);
  // Render twice: r187's WebGPU backend can apply a moved light's per-frame
  // uniforms one render late, so the first render flushes the update and the
  // second is the measured one.
  ref.render(quadScene, quadCamera);
  ref.render(quadScene, quadCamera);
  const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, TARGET_SIZE, 1);
  return SAMPLE_PIXEL_XS.map((px) =>
    [0, 1, 2, 3].map((channel) =>
      T.DataUtils.fromHalfFloat(bytes[px * 4 + channel]),
    ),
  );
}

window.lightingNodesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;

  const scene = new Scene();
  const geometry = planeGeometry({ width: 2, height: 2 });
  const mesh = new Mesh(geometry);
  scene.add(mesh);
  const nativeLights = { A: nativeLight(LIGHT_A), B: nativeLight(LIGHT_B) };
  scene.add(nativeLights.A, nativeLights.B);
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

  const refScene = new T.Scene();
  const quadGeometry = new T.PlaneGeometry(2, 2);
  const quad = new T.Mesh(quadGeometry);
  refScene.add(quad);
  const refLights = { A: referenceLight(LIGHT_A), B: referenceLight(LIGHT_B) };
  refScene.add(refLights.A, refLights.B);
  const quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  quadCamera.position.z = 2;
  const rt = new T.RenderTarget(TARGET_SIZE, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;

  // Each row names its lights by key; the page resolves the key to the bound
  // pair of lights and the CPU oracle to the light's authored parameters, so
  // one dropped or reordered light cannot satisfy the rows.
  const key = (list) => list.map((name) => (name === "A" ? LIGHT_A : LIGHT_B));
  const plans = [
    { name: "lights-single", keys: ["A"] },
    { name: "lights-pair", keys: ["A", "B"] },
    { name: "lights-empty-contributions", keys: [], materialLightings: true },
    { name: "context-full", keys: ["A", "B"], materialLightings: true },
    {
      name: "context-backdrop",
      keys: ["A", "B"],
      materialLightings: true,
      backdrop: true,
    },
    {
      name: "lights-base-contribution",
      keys: ["A", "B"],
      materialLightings: true,
      baseLighting: true,
    },
  ];
  const rows = [];
  const trash = [];
  try {
    for (const plan of plans) {
      const built = nativeRow(
        plan.keys.map((name) => nativeLights[name]),
        plan,
      );
      const material = referenceRow(
        plan.keys.map((name) => refLights[name]),
        plan,
      );
      trash.push(built.material, material);
      const actual = await runNativeRow(
        native,
        scene,
        mesh,
        camera,
        target,
        built,
      );
      const reference = await runReferenceRow(
        ref,
        refScene,
        quad,
        quadCamera,
        rt,
        material,
      );
      rows.push({
        name: plan.name,
        lights: key(plan.keys),
        materialLightings: !!plan.materialLightings,
        backdrop: !!plan.backdrop,
        actual,
        reference,
        expected: SAMPLE_PIXEL_XS.map((px) =>
          expectedLightingPixel(px, { lights: key(plan.keys), ...plan }),
        ),
      });
    }

    // The sweep row re-authors the context after light A's intensity and range
    // move — r187's `AnalyticLightNode` and `PointLightNode` read their
    // uniforms from the light per frame and the mirror bindings read the same
    // properties per draw; the host checks pin both update contracts on one
    // compiled graph.
    const sweepA = { ...LIGHT_A, threeIntensity: 4 * Math.PI, range: 2.5 };
    nativeLights.A.intensity = sweepA.threeIntensity / Math.PI;
    nativeLights.A.range = sweepA.range;
    refLights.A.intensity = sweepA.threeIntensity;
    refLights.A.distance = sweepA.range;
    const sweepPlan = {
      name: "context-sweep",
      keys: ["A", "B"],
      materialLightings: true,
    };
    const built = nativeRow(
      sweepPlan.keys.map((name) => nativeLights[name]),
      sweepPlan,
    );
    const material = referenceRow(
      sweepPlan.keys.map((name) => refLights[name]),
      sweepPlan,
    );
    trash.push(built.material, material);
    const actual = await runNativeRow(
      native,
      scene,
      mesh,
      camera,
      target,
      built,
    );
    const reference = await runReferenceRow(
      ref,
      refScene,
      quad,
      quadCamera,
      rt,
      material,
    );
    rows.push({
      name: "context-sweep",
      lights: [sweepA, LIGHT_B],
      materialLightings: true,
      backdrop: false,
      actual,
      reference,
      expected: SAMPLE_PIXEL_XS.map((px) =>
        expectedLightingPixel(px, {
          lights: [sweepA, LIGHT_B],
          materialLightings: true,
        }),
      ),
    });
    nativeLights.A.intensity = LIGHT_A.threeIntensity / Math.PI;
    nativeLights.A.range = LIGHT_A.range;
    refLights.A.intensity = LIGHT_A.threeIntensity;
    refLights.A.distance = LIGHT_A.range;
  } finally {
    for (const item of trash) item.dispose();
    geometry.dispose();
    target.dispose();
    quadGeometry.dispose();
    rt.dispose();
    refLights.A.dispose();
    refLights.B.dispose();
    native.dispose();
    await ref.dispose();
  }
  return rows;
};
document.body.dataset.lightingNodes = "ready";
