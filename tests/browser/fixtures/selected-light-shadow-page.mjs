import { Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import {
  createClassicLightingMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderLightBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerGlShadowAtlas,
  registerShadowPipeline,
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/selected-light-shadow-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const colors = [
  [0.6, 0.12, 0.04],
  [0.04, 0.48, 0.2],
];
function nativeSun(color, kind) {
  if (kind !== "directional") {
    const Light = kind === "spot" ? SpotLight : PointLight;
    const light = new Light({
      color,
      intensity: 4,
      innerConeAngle: 0.65,
      outerConeAngle: 0.75,
      castShadow: true,
      shadow: { mapSize: 64, near: 0.1, far: 6, bias: 0 },
    });
    light.position.z = 2;
    return light;
  }
  const light = new DirectionalLight({
    color,
    castShadow: true,
    shadow: { mapSize: 64, extent: 1.25, near: 0.1, far: 5, bias: 0 },
  });
  light.position.z = 2;
  return light;
}
window.selectedLightShadowProbe = async (gpu, kind = "directional") => {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} ${kind}`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  registerShadowPipeline();
  registerGlShadowAtlas();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const scene = new Scene(),
    suns = colors.map((c, i) => nativeSun(c, i === 0 ? kind : "directional"));
  const pad = new PointLight({ intensity: 0 });
  suns[0].layers = 2;
  suns[1].layers = 1;
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  const geo = planeGeometry({ width: 2, height: 2 }),
    half = planeGeometry({ width: 1, height: 2 });
  let binding;
  const material = createClassicLightingMaterial({ model: "lambert" }, (g) => {
    binding = new ShaderLightBindings(g, suns[0]);
    return {
      shadow: {
        slot: binding.read("shadowSlot"),
        visibility: g.uniform("transmission", "vec3"),
      },
    };
  });
  setShaderDrawHooks(material, { object: binding.update });
  const receiver = new Mesh(geo, material);
  receiver.castShadow = false;
  receiver.layers = 3;
  const hidden = new UnlitMaterial({
    shadowSide: "double",
    colorWrite: false,
    depthWrite: false,
  });
  const blocker = new Mesh(half, hidden);
  blocker.layers = 3;
  blocker.castShadow = true;
  blocker.position.set(-0.5, 0, 0.4);
  scene.add(receiver, blocker, ...suns);
  const target = new RenderTarget({ width: 16, height: 8 });
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(camera);
    for (const mode of [
      "primary",
      "secondary",
      "moved",
      "no-shadow",
      "receiver-off",
      "absent",
      "selected-view",
      "other-view",
      "restored",
    ]) {
      if (mode === "secondary") {
        scene.remove(suns[0]);
        scene.add(pad, suns[0]);
      }
      const x = mode === "moved" ? 0.5 : 0,
        z = mode === "moved" ? 2.5 : 2;
      suns[0].position.x = x;
      suns[0].position.z = z;
      suns[0].rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(x, z));
      suns[0].castShadow = mode !== "no-shadow";
      receiver.receiveShadow = mode !== "receiver-off";
      suns[0].visible = mode !== "absent";
      if (mode === "restored") {
        scene.remove(pad);
        scene.remove(suns[1]);
        scene.add(suns[1]);
      }
      const filter = mode === "moved" ? [0.75, 0.25, 0.125] : [0.25, 0.5, 0.75];
      material.setUniform("transmission", filter);
      resolveWorldTransforms(scene);
      const layerMask =
        mode === "selected-view" ? 2 : mode === "other-view" ? 1 : 3;
      native.render(
        scene,
        [{ ...createFullscreenViewport(camera), layerMask }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await native.readPixels(target));
      const expected = r187("expected");
      const sample = (data, row) =>
        [3, 12].flatMap((x) =>
          Array.from(data.slice(4 * (16 * row + x), 4 * (16 * row + x + 1))),
        );
      const swatch = (occluded) =>
        [0, 1, 2]
          .map((i) => {
            const pixelX = occluded ? -0.5625 : 0.5625,
              pixelY = 0.125;
            const distance = Math.hypot(x - pixelX, pixelY, z);
            const diffuse =
              kind === "directional"
                ? z / Math.hypot(x, z)
                : (4 * z) / distance ** 3;
            const selected =
              mode === "absent" || mode === "other-view"
                ? 0
                : occluded && mode !== "no-shadow" && mode !== "receiver-off"
                  ? 0
                  : colors[0][i] *
                    diffuse *
                    (mode === "no-shadow" || mode === "receiver-off"
                      ? 1
                      : filter[i]);
            const other =
              mode === "selected-view" || (occluded && mode !== "receiver-off")
                ? 0
                : colors[1][i];
            return Math.round(255 * (selected + other));
          })
          .concat(255);
      rows.push({
        mode,
        slot: material.getUniform("fourLight0_shadowSlot")[0],
        actual: sample(actual, 4),
        reference: sample(expected, 0),
        expected: [...swatch(true), ...swatch(false)],
      });
    }
    return rows;
  } finally {
    setShaderDrawHooks(material, null);
    for (const item of [material, hidden, geo, half, target, native])
      item.dispose();
  }
};
document.body.dataset.selectedLightShadow = "ready";
