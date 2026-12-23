import { materialEnvironmentFrames } from "./shader-material-environment.mjs";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, PointMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderMaterialProperties,
  Texture,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-material-values-page.json" with { type: "json" };
const recorded = recordedPage(recording);
const shadingGroups = [
  [
    ["diffuseColor", 3, "color"],
    ["diffuseContribution", 3, "physical"],
    ["metalness", 1, "metalness"],
    ["diffuseRoughness", 1, "physical"],
  ],
  [
    ["specularColor", 3, "physical"],
    ["specularColorBlended", 3, "physical"],
    ["specularF90", 1, "physical"],
    ["ior", 1, "ior"],
  ],
  [
    ["clearcoat", 1, "clearcoat"],
    ["sheen", 3, "sheen"],
    ["sheenRoughness", 1, "sheenRoughness"],
    ["iridescence", 1, "iridescence"],
    ["iridescenceIOR", 1, "iridescenceIOR"],
    ["iridescenceThickness", 1, "iridescenceThickness"],
  ],
  [
    ["transmission", 1, "transmission"],
    ["thickness", 1, "thickness"],
    ["attenuationDistance", 1, "attenuationDistance"],
    ["attenuationColor", 3, "attenuationColor"],
    ["dispersion", 1, "dispersion"],
  ],
  [
    ["emissive", 3, "emissive"],
    ["ambientOcclusion", 1, "ao"],
    ["retroreflectivity", 1, "retroreflectivity"],
  ],
];

const groups = [
  [
    ["color", 3],
    ["colorChannels"],
    ["emissiveChannels"],
    ["opacityChannels", 3],
    ["opacity"],
    ["alphaTest"],
    ["emissive", 3],
    ["specularStrength"],
  ],
  [
    ["roughness"],
    ["metalness"],
    ["diffuseRoughness"],
    ["clearcoat"],
    ["clearcoatRoughness"],
    ["constructor"],
  ],
  [["specularIntensity"], ["specularColor", 3]],
  [["specular", 3]],
  [["shininess"]],
  [["reflectivity"]],
  [
    ["sheen", 3],
    ["sheenRoughness"],
    ["anisotropy", 2],
    ["anisotropyVector", 2],
  ],
  [
    ["iridescence"],
    ["iridescenceIOR"],
    ["iridescenceThickness"],
    ["transmission"],
    ["thickness"],
    ["ior"],
    ["attenuationDistance"],
    ["attenuationColor", 3],
  ],
  [["dispersion"], ["retroreflectivity"], ["ao"], ["lightMap", 3]],
  [
    ["normal", 3],
    ["clearcoatNormal", 3],
  ],
  [
    ["normalTangent", 3],
    ["clearcoatTangent", 3],
  ],
  [["normalObject", 3]],
  [["normalBump", 3]],
  [
    ["rotation"],
    ["lineScale"],
    ["lineDashSize"],
    ["lineGapSize"],
    ["lineWidth"],
    ["lineDashOffset"],
    ["pointSize"],
  ],
];
const slots = [
  "map",
  "alphaMap",
  "specularMap",
  "metalRoughnessMap",
  "emissiveMap",
  "clearcoatMap",
  "clearcoatRoughnessMap",
  "diffuseRoughnessMap",
  "specularIntensityMap",
  "specularColorMap",
  "sheenColorMap",
  "sheenRoughnessMap",
  "anisotropyMap",
  "iridescenceThicknessMap",
  "thicknessMap",
  "transmissionMap",
  "occlusionMap",
  "lightMap",
  "normalMap",
  "clearcoatNormalMap",
];
const factors = [
  "opacity",
  "roughness",
  "metalness",
  "diffuseRoughness",
  "clearcoat",
  "clearcoatRoughness",
  "specularIntensity",
  "transmission",
  "thickness",
  "sheenRoughness",
  "iridescence",
  "dispersion",
  "retroreflectivity",
  "anisotropy",
];
const detailNumbers = [
  "sheen",
  "shininess",
  "rotation",
  "emissiveIntensity",
  "lineScale",
  "lineDashSize",
  "lineGapSize",
  "lineWidth",
  "lineDashOffset",
];
function state(source, details, step, textures) {
  const t = 0.1 + step * 0.07;
  source.baseColor.splice(0, 3, 0.3 + t, 0.7 - t, 0.42);
  source.emissive.splice(0, 3, 0.28 + t, 0.51, 0.6 - t);
  source.sheenColor.splice(0, 3, 0.53, 0.27 + t, 0.66);
  source.specularColor.splice(0, 3, 0.68, 0.26, 0.37 + t);
  source.attenuationColor.splice(0, 3, 0.61, 0.21 + t, 0.47);
  for (const name of factors)
    source[name] = name === "sheenRoughness" && step === 0 ? 0 : 0.31 + t;
  source.ior = 1.23 + t;
  source.iridescenceIOR = 1.31 + t;
  source.attenuationDistance = 1.24 + t;
  source.iridescenceThicknessRange = [0.45 + t, 1.7 - t];
  source.alphaCutoff = 0.12 + t;
  source.anisotropyRotation = 0.53 + t;
  source.occlusionStrength = 0.81 - t;
  source.lightMapIntensity = 1.13 - t;
  source.lightMapChannel = 0;
  source.normalScale = 0.67 + t;
  source.clearcoatNormalScale = 0.44 + t;
  details.specular = [0.45 + t, 0.34, 0.58];
  for (const key of detailNumbers) details[key] = 0.77 - t;
  source.size = 1.15 + t;
  for (const key of slots)
    (key === "alphaMap" || key === "specularMap" ? details : source)[key] =
      textures[step] ?? null;
}
export async function materialValues(gpu, mode = false) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 2, height: 1 });
  const camera = new OrthographicCamera({ near: 0.1, far: 10 });
  camera.position.z = 2;
  const view = createFullscreenViewport(camera),
    scene = new Scene();
  scene.add(camera);
  const geometry = planeGeometry({ width: 2, height: 2 });
  const tangents = Float32Array.from(
    { length: 16 },
    (_, i) => [0.6, 0.8, 0, -1][i % 4],
  );
  // The corner data of the r187 PlaneGeometry(2, 2).
  const nativeTangent = new BufferGeometry({
    positions: Float32Array.of(-1, 1, 0, 1, 1, 0, -1, -1, 0, 1, -1, 0),
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1),
    uvs: Float32Array.of(0, 1, 1, 1, 0, 0, 1, 0),
    tangents,
    indices: Uint16Array.of(0, 2, 1, 2, 3, 1),
  });
  const data = [
    [48, 103, 183, 213, 212, 42, 92, 127],
    [147, 234, 58, 83, 98, 185, 219, 255],
  ];
  const nativeTex = data.map(
    (bytes) =>
      new Texture({
        width: 2,
        height: 1,
        data: new Uint8Array(bytes),
        role: "data",
        minFilter: "nearest",
        magFilter: "nearest",
      }),
  );
  const rows = [],
    r187 = recorded.inOrder(
      `${gpu ? "webgpu" : "webgl"}${mode === "shading" ? " shading" : ""}`,
    );
  try {
    if (mode === true)
      return await materialEnvironmentFrames({
        backend: gpu ? "webgpu" : "webgl",
        renderer,
        scene,
        view,
        target,
        geometry,
      });
    for (const group of mode === "shading" ? shadingGroups : groups) {
      const source = new PointMaterial(),
        details =
          group[0][0] === "normalObject" ? { normalSpace: "object" } : {},
        b = new NodeMaterialBuilder(),
        bindings = new ShaderMaterialProperties(b, source, details);
      const selection = b.uniform("selection", "float");
      let n = b.constant([0, 0, 0]);
      for (const [i, [name, width = 1, shadingInput]] of group.entries()) {
        const expr =
          shadingInput === "physical"
            ? bindings.readPhysical(name)
            : bindings.read(
                shadingInput ??
                  (name === "constructor"
                    ? "roughness"
                    : name.startsWith("normal")
                      ? "normal"
                      : name.startsWith("clearcoatTangent")
                        ? "clearcoatNormal"
                        : name),
              );
        const value =
          name === "opacityChannels"
            ? expr.swizzle("yzw")
            : name.endsWith("Channels")
              ? expr.swizzle("w")
              : expr;
        const rgb =
          width === 3
            ? value
            : width === 2
              ? b.vec3(value, 0)
              : b.vec3(value, value, value);
        const gain = mode === "shading" && name === "specularColor" ? 16 : 1;
        n = selection
          .compare("==", i)
          .choose(gain === 1 ? rgb : rgb.multiply(gain), n);
      }
      b.output.color = b.vec4(n.multiply(0.22).add(0.31), 1);
      const m = b.build(),
        mesh = new Mesh(
          group[0][0] === "normalTangent" ? nativeTangent : geometry,
          m,
        );
      setShaderDrawHooks(m, { object: bindings.update });
      scene.add(mesh);
      try {
        for (let phase = 0; phase < 4; phase++) {
          state(source, details, phase, [null, ...nativeTex, null]);
          source.setTextureTransform(
            "map",
            phase === 2 ? { offset: [1, 0], repeat: [-1, 1] } : null,
          );
          source.normalMapFlipY = source.clearcoatNormalMapFlipY = phase === 2;
          source.normalScaleY = phase === 1 ? 0 : -1.25;
          source.clearcoatNormalScaleY = phase === 1 ? -1.5 : 0;
          if (group[0][0] === "normalBump") {
            details.bumpScale = 0.32;
            details.bumpMap = source.normalMap;
            source.normalMap = null;
          }
          resolveWorldTransforms(scene);
          for (const [index, [name]] of group.entries()) {
            m.setUniform("selection", index);
            renderer.render(scene, [view], undefined, target);
            const expected = r187(`phase ${phase}`);
            rows.push({
              name,
              phase,
              actual: [...new Uint8Array(await renderer.readPixels(target))],
              expected,
            });
          }
        }
      } finally {
        scene.remove(mesh);
        setShaderDrawHooks(m, null);
        bindings.dispose();
        m.dispose();
        source.dispose();
      }
    }
  } finally {
    geometry.dispose();
    nativeTangent.dispose();
    target.dispose();
    nativeTex.forEach((t) => t.dispose());
    renderer.dispose();
  }
  return rows;
}
window.materialValues = materialValues;
document.body.dataset.materialValues = "ready";
