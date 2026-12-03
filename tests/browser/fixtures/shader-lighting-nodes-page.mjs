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
  FLAT_BACKDROP,
  IRRADIANCE,
  LIGHT_A,
  LIGHT_B,
  LIGHT_C_DECAY0,
  LIGHT_D_PAST_CUTOFF,
  ORDER_LIGHTS,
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
  const ao = plan.ao === undefined ? b.uv().swizzle("x") : b.constant(plan.ao);
  const irradiance = b.vec3(...IRRADIANCE);
  const backdrop = plan.flatBackdrop
    ? b.vec3(...FLAT_BACKDROP)
    : b.vec3(
        b.constant(BACKDROP_LOW[0]).mix(b.constant(BACKDROP_HIGH[0]), ao),
        b.constant(BACKDROP_LOW[1]).mix(b.constant(BACKDROP_HIGH[1]), ao),
        b.constant(BACKDROP_LOW[2]).mix(b.constant(BACKDROP_HIGH[2]), ao),
      );
  // `hasAO` / `hasIrradiance` narrow the pair so a row can pin one contribution
  // at a time. r187's context starts with ambient occlusion 1 and irradiance 0,
  // so an AO-only row reads as zero and an irradiance-only row must survive
  // untouched whatever the AO slot does.
  const contributions = plan.materialLightings
    ? [
        ...(plan.baseLighting ? [new ShaderLightingNode()] : []),
        ...(plan.hasAO === false ? [] : [new ShaderAONode(ao)]),
        ...(plan.hasIrradiance === false
          ? []
          : [new ShaderIrradianceNode(irradiance)]),
      ]
    : [];
  const usesBackdrop = plan.backdrop || plan.flatBackdrop;
  // `backdrop: true` is the original sweep row: the viewport-sweeping backdrop
  // mixed by the same `u` the AO operand carries. A `flatBackdrop` row names its
  // alpha explicitly instead — `null` is the replace form (no alpha operand at
  // all) and a number is a constant mix factor.
  const alphaOperand = plan.flatBackdrop
    ? plan.backdropAlpha === null || plan.backdropAlpha === undefined
      ? null
      : b.constant(plan.backdropAlpha)
    : ao;
  const context = shaderLightingContext(
    b,
    fourLights(lightsList),
    nativeProbeModel(b),
    contributions,
    usesBackdrop ? backdrop : null,
    usesBackdrop ? alphaOperand : null,
  );
  b.output.color = b.vec4(context.outgoing, 1);
  return { material: b.build(), bindings: context.bindings };
}

/** Builds the r187 lighting context for the same row shape. */
function referenceRow(refLightsList, plan) {
  const ao = plan.ao === undefined ? uv().x : plan.ao;
  const irradiance = vec3(...IRRADIANCE);
  const backdrop = plan.flatBackdrop
    ? vec3(...FLAT_BACKDROP)
    : vec3(
        mix(BACKDROP_LOW[0], BACKDROP_HIGH[0], ao),
        mix(BACKDROP_LOW[1], BACKDROP_HIGH[1], ao),
        mix(BACKDROP_LOW[2], BACKDROP_HIGH[2], ao),
      );
  const usesBackdrop = plan.backdrop || plan.flatBackdrop;
  const alphaOperand = plan.flatBackdrop
    ? plan.backdropAlpha === null || plan.backdropAlpha === undefined
      ? null
      : plan.backdropAlpha
    : ao;
  const material = new T.MeshBasicNodeMaterial({ depthWrite: false });
  material.fragmentNode = vec4(
    lightingContext(
      lights(refLightsList),
      PROBE_MODEL,
      plan.materialLightings
        ? [
            ...(plan.baseLighting ? [new LightingNode()] : []),
            ...(plan.hasAO === false ? [] : [new AONode(ao)]),
            ...(plan.hasIrradiance === false
              ? []
              : [new IrradianceNode(irradiance)]),
          ]
        : [],
      usesBackdrop ? backdrop : null,
      usesBackdrop ? alphaOperand : null,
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
  const nativeLights = {
    A: nativeLight(LIGHT_A),
    B: nativeLight(LIGHT_B),
    C: nativeLight(LIGHT_C_DECAY0),
    D: nativeLight(LIGHT_D_PAST_CUTOFF),
  };
  scene.add(...Object.values(nativeLights));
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
  const refLights = {
    A: referenceLight(LIGHT_A),
    B: referenceLight(LIGHT_B),
    C: referenceLight(LIGHT_C_DECAY0),
    D: referenceLight(LIGHT_D_PAST_CUTOFF),
  };
  refScene.add(...Object.values(refLights));
  const quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  quadCamera.position.z = 2;
  const rt = new T.RenderTarget(TARGET_SIZE, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;

  // Each row names its lights by key; the page resolves the key to the bound
  // pair of lights and the CPU oracle to the light's authored parameters, so
  // one dropped or reordered light cannot satisfy the rows.
  const LIGHT_BY_KEY = {
    A: LIGHT_A,
    B: LIGHT_B,
    C: LIGHT_C_DECAY0,
    D: LIGHT_D_PAST_CUTOFF,
  };
  const key = (list) => list.map((name) => LIGHT_BY_KEY[name]);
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
    // Challenger rows. Each targets one r187 behaviour the credited rows above
    // leave unobservable: a decay-0 falloff, a light past its cutoff, a
    // three-light array whose model terms do not commute, and the four
    // backdrop forms the `LightsNode.setup` branch distinguishes.
    { name: "lights-decay-zero", keys: ["C"] },
    {
      // Light D is past its range, so `1 - (d/range)^4` clamps to zero and its
      // direct term vanishes. The material lightings keep the row off the clear
      // colour, so the row cannot be satisfied by an empty framebuffer; the
      // check proves the direct term is what disappeared by comparing against
      // the same light with an unbounded range.
      name: "lights-past-cutoff",
      keys: ["D"],
      materialLightings: true,
    },
    { name: "lights-order-abc", keys: ["A", "C", "B"] },
    {
      name: "context-backdrop-replace",
      keys: ["A", "B"],
      materialLightings: true,
      flatBackdrop: true,
      backdropAlpha: null,
    },
    {
      name: "context-backdrop-alpha0",
      keys: ["A", "B"],
      materialLightings: true,
      flatBackdrop: true,
      backdropAlpha: 0,
    },
    {
      name: "context-backdrop-alpha-half",
      keys: ["A", "B"],
      materialLightings: true,
      flatBackdrop: true,
      backdropAlpha: 0.5,
    },
    {
      name: "context-backdrop-alpha1",
      keys: ["A", "B"],
      materialLightings: true,
      flatBackdrop: true,
      backdropAlpha: 1,
    },
    {
      // AO with no irradiance: r187's context irradiance starts at zero, so the
      // indirect term has to vanish whatever the AO slot holds. The light keeps
      // the row off black.
      name: "contributions-ao-only",
      keys: ["A"],
      materialLightings: true,
      hasIrradiance: false,
      ao: 0.25,
    },
    {
      // Irradiance with no AO: r187's context ambient occlusion starts at one,
      // so the irradiance has to pass through untouched. A mirror that
      // defaulted the occlusion to zero renders this row black.
      name: "contributions-irradiance-only",
      keys: ["A"],
      materialLightings: true,
      hasAO: false,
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

    // The sweep row renders a light at its authored intensity and range moved —
    // r187's `AnalyticLightNode` and `PointLightNode` read their uniforms from
    // the light per frame and the mirror bindings read the same properties per
    // draw; the host checks pin both update contracts on one compiled graph.
    //
    // The retuned light is a fresh object rather than an in-place edit of
    // `refLights.A`. r187's WebGPU backend applies a moved light's per-frame
    // uniforms one render late often enough that editing the shared light made
    // this row fail about one run in six, with the r187 readback still showing
    // the previous frame. A distinct light keeps the row measuring the values it
    // claims to sweep.
    const sweepA = { ...LIGHT_A, threeIntensity: 4 * Math.PI, range: 2.5 };
    nativeLights.E = nativeLight(sweepA);
    refLights.E = referenceLight(sweepA);
    scene.add(nativeLights.E);
    refScene.add(refLights.E);
    const sweepPlan = {
      name: "context-sweep",
      keys: ["E", "B"],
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
  } finally {
    for (const item of trash) item.dispose();
    geometry.dispose();
    target.dispose();
    quadGeometry.dispose();
    rt.dispose();
    refLights.A.dispose();
    refLights.B.dispose();
    refLights.E.dispose();
    native.dispose();
    await ref.dispose();
  }
  return rows;
};
document.body.dataset.lightingNodes = "ready";
