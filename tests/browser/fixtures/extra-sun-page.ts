import { planeGeometry } from "@fourjs/geometry";
import {
  LitMaterial,
  NodeMaterialBuilder,
  UnlitMaterial,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerShadowPipeline,
  registerGlShadowAtlas,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  PointLight,
  SpotLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** An orthographic 16-texel map contains a constant blocker on its left half and far depth on its right. */
export async function probeExtraSun(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  registerGlShadowAtlas();
  registerShadowPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  await renderer.initialize({ canvas });
  renderer.resize(16, 16);
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 5,
    });
  camera.position.z = 2;
  camera.updateProjectionMatrix();
  const geometry = planeGeometry({ width: 2, height: 2 }),
    half = planeGeometry({ width: 1, height: 2 });
  const b = new NodeMaterialBuilder();
  const shadow = b.directionalShadow(
    b.attribute("position"),
    b.attribute("normal"),
  );
  b.output.color = b.vec4(shadow, shadow, shadow, 1);
  const nodeMaterial = b.build();
  const secondary = b.directionalShadow(
    b.attribute("position"),
    b.attribute("normal"),
    1,
  );
  const missing = b.directionalShadow(
    b.attribute("position"),
    b.attribute("normal"),
    3,
  );
  b.output.color = b.vec4(shadow, secondary, missing, 1);
  const selected = b.build(),
    material = new LitMaterial({ color: [1, 1, 1, 1] }),
    hidden = new UnlitMaterial({
      shadowSide: "double",
      colorWrite: false,
      depthWrite: false,
    });
  const receiver = new Mesh<LitMaterial | typeof nodeMaterial>(
      geometry,
      material,
    ),
    blocker = new Mesh(half, hidden);
  receiver.castShadow = false;
  blocker.position.set(-0.5, 0, 1.5);
  const primary = new DirectionalLight({
    color: [1, 0, 0],
    intensity: 0.8,
    shadow: { mapSize: 16, extent: 1, near: 0.1, far: 2.6, bias: 0 },
  });
  primary.position.z = 2;
  const sun = new DirectionalLight({
    color: [0, 1, 0],
    intensity: 0.7,
    castShadow: true,
    shadow: { mapSize: 16, extent: 1, near: 0.1, far: 2.6, bias: 0 },
  });
  sun.position.z = 2;
  scene.ambientLight.fill(0);
  scene.add(camera, receiver, blocker, primary, sun);
  const target = new RenderTarget({ width: 16, height: 16 });
  const sample = async () => {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0.25, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return [2, 13].map((x) =>
      Array.from(bytes.subarray((8 * 16 + x) * 4, (8 * 16 + x) * 4 + 3)),
    );
  };
  try {
    const first = await sample();
    blocker.position.set(0.5, 0, 1.5);
    const moved = await sample();
    primary.castShadow = true;
    const both = await sample();
    sun.castShadow = false;
    const primaryOnly = await sample();
    sun.castShadow = true;
    primary.castShadow = false;
    receiver.material = nodeMaterial;
    const node = await sample();
    receiver.material = selected;
    const secondaryNode = await sample();
    primary.castShadow = true;
    sun.castShadow = false;
    const primaryNode = await sample();
    receiver.material = material;
    sun.castShadow = true;
    primary.shadow.intensity = 0.25;
    sun.shadow.intensity = 0.75;
    const partial = await sample();
    primary.shadow.intensity = 0;
    sun.shadow.intensity = 0;
    const zero = await sample();
    primary.shadow.intensity = sun.shadow.intensity = 1;
    blocker.position.set(-0.5, 0, 1.5);
    const baseline = await sample();
    primary.shadow.autoUpdate = false;
    blocker.position.set(0.5, 0, 1.5);
    const frozen = await sample();
    primary.shadow.needsUpdate = true;
    const refreshed = await sample();
    const consumed = !primary.shadow.needsUpdate;
    sun.shadow.autoUpdate = false;
    blocker.position.set(-0.5, 0, 1.5);
    const bothFrozen = await sample();
    primary.intensity = sun.intensity = 0;
    primary.castShadow = sun.castShadow = false;
    blocker.position.set(0.5, 0, 1.5);
    const punctual = [];
    for (const light of [
      new SpotLight({ outerConeAngle: 1 }),
      new PointLight(),
    ]) {
      light.position.set(0.5, 0, 2);
      light.castShadow = true;
      light.shadow.mapSize = 64;
      light.shadow.normalBias = 0;
      light.shadow.near = 0.1;
      light.shadow.far = 4;
      scene.add(light);
      const values = [];
      for (const strength of [0, 0.5, 1]) {
        light.shadow.intensity = strength;
        values.push((await sample())[1][0]);
      }
      punctual.push(values);
      scene.remove(light);
    }
    return {
      baseline,
      frozen,
      refreshed,
      consumed,
      bothFrozen,
      punctual,
      partial,
      zero,
      first,
      moved,
      both,
      primaryOnly,
      node,
      secondaryNode,
      primaryNode,
    };
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    half.dispose();
    material.dispose();
    nodeMaterial.dispose();
    selected.dispose();
    hidden.dispose();
  }
}

declare global {
  interface Window {
    extraSunProbe: typeof probeExtraSun;
  }
}
window.extraSunProbe = probeExtraSun;
document.body.dataset["extraSun"] = "ready";
