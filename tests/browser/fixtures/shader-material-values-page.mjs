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
import * as T from "three/webgpu";
import {
  vec2,
  vec3,
  vec4,
  float,
  uniform,
  materialColor,
  materialOpacity,
  materialAlphaTest,
  materialRoughness,
  materialMetalness,
  materialDiffuseRoughness,
  materialClearcoat,
  materialClearcoatRoughness,
  materialSpecularIntensity,
  materialSpecularColor,
  materialSpecularStrength,
  materialEmissive,
  materialShininess,
  materialSpecular,
  materialReflectivity,
  materialSheen,
  materialSheenRoughness,
  materialAnisotropy,
  materialAnisotropyVector,
  materialIridescence,
  materialIridescenceIOR,
  materialIridescenceThickness,
  materialTransmission,
  materialThickness,
  materialIOR,
  materialAttenuationDistance,
  materialAttenuationColor,
  materialDispersion,
  materialRetroreflectivity,
  materialAO,
  materialLightMap,
  materialNormal,
  normalView,
  clearcoatNormalView,
  materialClearcoatNormal,
  materialRotation,
  materialLineScale,
  materialLineDashSize,
  materialLineGapSize,
  materialLineWidth,
  materialLineDashOffset,
  materialPointSize,
  diffuseColor,
  diffuseContribution,
  metalness,
  diffuseRoughness,
  specularColor,
  specularColorBlended,
  specularF90,
  ior,
  clearcoat,
  sheen,
  sheenRoughness,
  iridescence,
  iridescenceIOR,
  iridescenceThickness,
  transmission,
  thickness,
  attenuationDistance,
  attenuationColor,
  dispersion,
  emissive,
  ambientOcclusion,
  retroreflectivity,
} from "three/tsl";

const shadingMapFamilies = [
  ["map", "metalnessMap", "diffuseRoughnessMap"],
  ["map", "metalnessMap", "specularColorMap", "specularIntensityMap"],
  [
    "clearcoatMap",
    "sheenColorMap",
    "sheenRoughnessMap",
    "iridescenceThicknessMap",
  ],
  ["transmissionMap", "thicknessMap"],
  ["emissiveMap", "aoMap"],
];
const shadingGroups = [
  [
    ["diffuseColor", diffuseColor, 3, "color"],
    ["diffuseContribution", diffuseContribution, 3, "physical"],
    ["metalness", metalness, 1, "metalness"],
    ["diffuseRoughness", diffuseRoughness, 1, "physical"],
  ],
  [
    ["specularColor", specularColor, 3, "physical"],
    ["specularColorBlended", specularColorBlended, 3, "physical"],
    ["specularF90", specularF90, 1, "physical"],
    ["ior", ior, 1, "ior"],
  ],
  [
    ["clearcoat", clearcoat, 1, "clearcoat"],
    ["sheen", sheen, 3, "sheen"],
    ["sheenRoughness", sheenRoughness, 1, "sheenRoughness"],
    ["iridescence", iridescence, 1, "iridescence"],
    ["iridescenceIOR", iridescenceIOR, 1, "iridescenceIOR"],
    ["iridescenceThickness", iridescenceThickness, 1, "iridescenceThickness"],
  ],
  [
    ["transmission", transmission, 1, "transmission"],
    ["thickness", thickness, 1, "thickness"],
    ["attenuationDistance", attenuationDistance, 1, "attenuationDistance"],
    ["attenuationColor", attenuationColor, 3, "attenuationColor"],
    ["dispersion", dispersion, 1, "dispersion"],
  ],
  [
    ["emissive", emissive, 3, "emissive"],
    ["ambientOcclusion", ambientOcclusion, 1, "ao"],
    ["retroreflectivity", retroreflectivity, 1, "retroreflectivity"],
  ],
];

const groups = [
  [
    ["color", materialColor, 3],
    ["colorChannels", vec4(materialColor).a],
    ["emissiveChannels", vec4(materialEmissive).a],
    ["opacityChannels", vec4(materialOpacity).yzw, 3],
    ["opacity", materialOpacity],
    ["alphaTest", materialAlphaTest],
    ["emissive", materialEmissive, 3],
    ["specularStrength", materialSpecularStrength],
  ],
  [
    ["roughness", materialRoughness],
    ["metalness", materialMetalness],
    ["diffuseRoughness", materialDiffuseRoughness],
    ["clearcoat", materialClearcoat],
    ["clearcoatRoughness", materialClearcoatRoughness],
    ["constructor", null],
  ],
  [
    ["specularIntensity", materialSpecularIntensity],
    ["specularColor", materialSpecularColor, 3],
  ],
  [["specular", materialSpecular, 3]],
  [["shininess", materialShininess]],
  [["reflectivity", materialReflectivity]],
  [
    ["sheen", materialSheen, 3],
    ["sheenRoughness", materialSheenRoughness],
    ["anisotropy", materialAnisotropy, 2],
    ["anisotropyVector", materialAnisotropyVector, 2],
  ],
  [
    ["iridescence", materialIridescence],
    ["iridescenceIOR", materialIridescenceIOR],
    ["iridescenceThickness", materialIridescenceThickness],
    ["transmission", materialTransmission],
    ["thickness", materialThickness],
    ["ior", materialIOR],
    ["attenuationDistance", materialAttenuationDistance],
    ["attenuationColor", materialAttenuationColor, 3],
  ],
  [
    ["dispersion", materialDispersion],
    ["retroreflectivity", materialRetroreflectivity],
    ["ao", materialAO],
    ["lightMap", materialLightMap, 3],
  ],
  [
    ["normal", normalView, 3],
    ["clearcoatNormal", clearcoatNormalView, 3],
  ],
  [
    ["normalTangent", normalView, 3],
    ["clearcoatTangent", clearcoatNormalView, 3],
  ],
  [["normalObject", normalView, 3]],
  [["normalBump", normalView, 3]],
  [
    ["rotation", materialRotation],
    ["lineScale", materialLineScale],
    ["lineDashSize", materialLineDashSize],
    ["lineGapSize", materialLineGapSize],
    ["lineWidth", materialLineWidth],
    ["lineDashOffset", materialLineDashOffset],
    ["pointSize", materialPointSize],
  ],
];
const slots = [
  ["map", "map"],
  ["alphaMap", "alphaMap"],
  ["specularMap", "specularMap"],
  ["metalRoughnessMap", "roughnessMap", "metalnessMap"],
  ["emissiveMap", "emissiveMap"],
  ["clearcoatMap", "clearcoatMap"],
  ["clearcoatRoughnessMap", "clearcoatRoughnessMap"],
  ["diffuseRoughnessMap", "diffuseRoughnessMap"],
  ["specularIntensityMap", "specularIntensityMap"],
  ["specularColorMap", "specularColorMap"],
  ["sheenColorMap", "sheenColorMap"],
  ["sheenRoughnessMap", "sheenRoughnessMap"],
  ["anisotropyMap", "anisotropyMap"],
  ["iridescenceThicknessMap", "iridescenceThicknessMap"],
  ["thicknessMap", "thicknessMap"],
  ["transmissionMap", "transmissionMap"],
  ["occlusionMap", "aoMap"],
  ["lightMap", "lightMap"],
  ["normalMap", "normalMap"],
  ["clearcoatNormalMap", "clearcoatNormalMap"],
];
function state(source, details, oracle, physical, step, textures, refs) {
  const t = 0.1 + step * 0.07;
  source.baseColor.splice(0, 3, 0.3 + t, 0.7 - t, 0.42);
  oracle.color.setRGB(...source.baseColor.slice(0, 3));
  source.emissive.splice(0, 3, 0.28 + t, 0.51, 0.6 - t);
  oracle.emissive.setRGB(...source.emissive);
  source.sheenColor.splice(0, 3, 0.53, 0.27 + t, 0.66);
  oracle.sheenColor.setRGB(...source.sheenColor);
  source.specularColor.splice(0, 3, 0.68, 0.26, 0.37 + t);
  oracle.specularColor.setRGB(...source.specularColor);
  source.attenuationColor.splice(0, 3, 0.61, 0.21 + t, 0.47);
  oracle.attenuationColor.setRGB(...source.attenuationColor);
  for (const name of [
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
  ]) {
    const value = name === "sheenRoughness" && step === 0 ? 0 : 0.31 + t;
    source[name] = value;
    oracle[name] = value;
  }
  source.ior = oracle.ior = physical.ior = 1.23 + t;
  oracle.reflectivity = physical.reflectivity;
  source.iridescenceIOR = oracle.iridescenceIOR = 1.31 + t;
  source.attenuationDistance = oracle.attenuationDistance = 1.24 + t;
  source.iridescenceThicknessRange = [0.45 + t, 1.7 - t];
  [oracle.iridescenceThicknessMinimum, oracle.iridescenceThicknessMaximum] =
    source.iridescenceThicknessRange;
  source.alphaCutoff = oracle.alphaTest = 0.12 + t;
  source.anisotropyRotation = oracle.anisotropyRotation = 0.53 + t;
  source.occlusionStrength = oracle.aoMapIntensity = 0.81 - t;
  source.lightMapIntensity = oracle.lightMapIntensity = 1.13 - t;
  source.lightMapChannel = 0;
  source.normalScale = 0.67 + t;
  source.clearcoatNormalScale = 0.44 + t;
  oracle.normalScale.setScalar(source.normalScale);
  oracle.clearcoatNormalScale.setScalar(source.clearcoatNormalScale);
  details.specular = [0.45 + t, 0.34, 0.58];
  oracle.specular = new T.Color(...details.specular);
  for (const [key, refKey] of [
    ["sheen", "sheen"],
    ["shininess", "shininess"],
    ["rotation", "rotation"],
    ["emissiveIntensity", "emissiveIntensity"],
    ["lineScale", "scale"],
    ["lineDashSize", "dashSize"],
    ["lineGapSize", "gapSize"],
    ["lineWidth", "linewidth"],
    ["lineDashOffset", "dashOffset"],
  ])
    details[key] = oracle[refKey] = 0.77 - t;
  source.size = oracle.size = 1.15 + t;
  for (const [key, ...refKeys] of slots) {
    (key === "alphaMap" || key === "specularMap" ? details : source)[key] =
      textures[step] ?? null;
    for (const rk of refKeys) oracle[rk] = refs[step] ?? null;
  }
  oracle.needsUpdate = true;
}
export async function materialValues(gpu, mode = false) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  const target = new RenderTarget({ width: 2, height: 1 }),
    rt = new T.RenderTarget(2, 1);
  ref.setSize(2, 1);
  ref.setRenderTarget(rt);
  const camera = new OrthographicCamera({ near: 0.1, far: 10 }),
    tc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = tc.position.z = 2;
  const view = createFullscreenViewport(camera),
    scene = new Scene(),
    rs = new T.Scene();
  scene.add(camera);
  rs.add(tc);
  const geometry = planeGeometry({ width: 2, height: 2 }),
    referenceGeometry = new T.PlaneGeometry(2, 2);
  const tangentGeo = referenceGeometry.clone();
  tangentGeo.setAttribute(
    "tangent",
    new T.Float32BufferAttribute(
      Array.from({ length: 4 }, () => [0.6, 0.8, 0, -1]).flat(),
      4,
    ),
  );
  const nativeTangent = new BufferGeometry({
    positions: tangentGeo.attributes.position.array,
    normals: tangentGeo.attributes.normal.array,
    uvs: tangentGeo.attributes.uv.array,
    tangents: tangentGeo.attributes.tangent.array,
    indices: tangentGeo.index.array,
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
  const refTex = data.map((bytes) => {
    const tex = new T.DataTexture(new Uint8Array(bytes), 2, 1, T.RGBAFormat);
    tex.colorSpace = T.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
  const colorTextures = refTex.map((texture) => texture.clone());
  colorTextures[1].offset.set(1, 0);
  colorTextures[1].repeat.set(-1, 1);
  for (const texture of colorTextures) texture.needsUpdate = true;
  const physical = new T.MeshPhysicalMaterial();
  const rows = [];
  try {
    if (mode === true)
      return await materialEnvironmentFrames({
        renderer,
        ref,
        scene,
        rs,
        view,
        tc,
        target,
        rt,
        geometry,
        referenceGeometry,
      });
    for (const group of mode === "shading" ? shadingGroups : groups) {
      const source = new PointMaterial(),
        details =
          group[0][0] === "normalObject" ? { normalSpace: "object" } : {},
        b = new NodeMaterialBuilder(),
        bindings = new ShaderMaterialProperties(b, source, details),
        rm = new T.MeshPhysicalNodeMaterial();
      if (group[0][0].startsWith("normal")) {
        rm.normalNode = materialNormal;
        rm.clearcoatNormalNode = materialClearcoatNormal;
      }
      if (group[0][0] === "normalObject")
        rm.normalMapType = T.ObjectSpaceNormalMap;
      const selection = b.uniform("selection", "float"),
        rSelection = uniform(0);
      let n = b.constant([0, 0, 0]),
        r = vec3(0);
      for (const [
        i,
        [name, reference, width = 1, shadingInput],
      ] of group.entries()) {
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
                ),
          refNode = reference ?? new T.MaterialNode("roughness");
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
        const rr =
          width === 3
            ? vec3(refNode)
            : width === 2
              ? vec3(vec2(refNode), 0)
              : vec3(float(refNode));
        const gain = mode === "shading" && name === "specularColor" ? 16 : 1;
        n = selection
          .compare("==", i)
          .choose(gain === 1 ? rgb : rgb.multiply(gain), n);
        r = rSelection.equal(i).select(gain === 1 ? rr : rr.mul(gain), r);
      }
      b.output.color = b.vec4(n.multiply(0.22).add(0.31), 1);
      const routed = vec4(r.mul(0.22).add(0.31), 1);
      if (mode === "shading") rm.outputNode = routed;
      else rm.fragmentNode = routed;
      const m = b.build(),
        mesh = new Mesh(
          group[0][0] === "normalTangent" ? nativeTangent : geometry,
          m,
        ),
        tm = new T.Mesh(
          group[0][0] === "normalTangent" ? tangentGeo : referenceGeometry,
          rm,
        );
      setShaderDrawHooks(m, { object: bindings.update });
      scene.add(mesh);
      rs.add(tm);
      try {
        for (let phase = 0; phase < 4; phase++) {
          state(
            source,
            details,
            rm,
            physical,
            phase,
            [null, ...nativeTex, null],
            [null, ...refTex, null],
          );
          if (mode === "shading") rm.alphaTest = 0;
          source.setTextureTransform(
            "map",
            phase === 2 ? { offset: [1, 0], repeat: [-1, 1] } : null,
          );
          rm.map = [null, ...colorTextures, null][phase];
          if (mode === "shading") {
            const active = new Set(
              shadingMapFamilies[shadingGroups.indexOf(group)],
            );
            for (const [, ...referenceNames] of slots)
              for (const name of referenceNames)
                if (!active.has(name)) rm[name] = null;
            if (!active.has("transmissionMap")) rm.transmission = 0;
          }
          rm.needsUpdate = true;
          source.normalMapFlipY = source.clearcoatNormalMapFlipY = phase === 2;
          source.normalScaleY = phase === 1 ? 0 : -1.25;
          source.clearcoatNormalScaleY = phase === 1 ? -1.5 : 0;
          rm.normalScale.y = source.normalMapFlipY
            ? -source.normalScaleY
            : source.normalScaleY;
          rm.clearcoatNormalScale.y = source.clearcoatNormalMapFlipY
            ? -source.clearcoatNormalScaleY
            : source.clearcoatNormalScaleY;
          if (group[0][0] === "normalBump") {
            details.bumpScale = rm.bumpScale = 0.32;
            details.bumpMap = source.normalMap;
            rm.bumpMap = rm.normalMap;
            source.normalMap = null;
            rm.normalMap = null;
          }
          resolveWorldTransforms(scene);
          for (const [index, [name]] of group.entries()) {
            m.setUniform("selection", index);
            rSelection.value = index;
            renderer.render(scene, [view], undefined, target);
            ref.render(rs, tc);
            rows.push({
              name,
              phase,
              actual: [...new Uint8Array(await renderer.readPixels(target))],
              expected: [
                ...(await ref.readRenderTargetPixelsAsync(rt, 0, 0, 2, 1)),
              ],
            });
          }
        }
      } finally {
        scene.remove(mesh);
        rs.remove(tm);
        setShaderDrawHooks(m, null);
        bindings.dispose();
        m.dispose();
        rm.dispose();
        source.dispose();
      }
    }
  } finally {
    physical.dispose();
    geometry.dispose();
    referenceGeometry.dispose();
    tangentGeo.dispose();
    nativeTangent.dispose();
    target.dispose();
    rt.dispose();
    nativeTex.forEach((t) => t.dispose());
    refTex.forEach((t) => t.dispose());
    colorTextures.forEach((t) => t.dispose());
    renderer.dispose();
    await ref.dispose();
  }
  return rows;
}
window.materialValues = materialValues;
document.body.dataset.materialValues = "ready";
