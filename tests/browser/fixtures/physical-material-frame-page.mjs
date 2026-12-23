import { BufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, StandardMaterial } from "@fourjs/materials";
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
import recording from "./recorded/physical-material-frame-page.json" with { type: "json" };
const recorded = recordedPage(recording);
const names = Object.freeze([
  "roughness",
  "clearcoatRoughness",
  "anisotropy",
  "alphaT",
  "anisotropyT",
  "anisotropyB",
]);
const width = 4,
  height = 2;
function geometryFor(profile) {
  // The corner data of the r187 PlaneGeometry(2, 2).
  const positions = Float32Array.of(-1, 1, 0, 1, 1, 0, -1, -1, 0, 1, -1, 0),
    uvs = Float32Array.of(0, 1, 1, 1, 0, 0, 1, 0),
    indices = Uint16Array.of(0, 2, 1, 2, 3, 1);
  const normals = new Float32Array(12);
  for (let i = 0; i < 4; i++) {
    const curved = profile !== "plane",
      x = curved ? uvs[2 * i] * 0.54 - 0.13 : 0,
      y = curved ? uvs[2 * i + 1] * 0.32 - 0.08 : 0,
      inv = 1 / Math.hypot(x, y, 1);
    normals.set([x * inv, y * inv, inv], 3 * i);
  }
  const tangents =
    profile === "authored"
      ? Float32Array.from({ length: 16 }, (_, i) => [0.8, 0.6, 0, -1][i % 4])
      : undefined;
  if (profile === "mirrored")
    for (let i = 0; i < 4; i++) uvs[2 * i] = 1 - uvs[2 * i];
  return new BufferGeometry({
    positions,
    normals: profile === "missing" ? undefined : normals,
    tangents,
    uvs,
    indices,
  });
}
function materials(profile, name) {
  const source = new StandardMaterial(),
    b = new NodeMaterialBuilder();
  source.flatShading = profile === "flat";
  const inputs = new ShaderMaterialProperties(b, source, {
    hasNormals: profile !== "missing",
  });
  const native = inputs.readPhysical(name),
    rgb =
      b.typeOf(native) === "float" ? b.vec3(native, native, native) : native;
  b.output.color = b.vec4(rgb.multiply(0.231).add(0.421), 1);
  const material = b.build();
  setShaderDrawHooks(material, { object: inputs.update });
  return { source, material, inputs };
}
export async function physicalFrameProbe(gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width, height });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 2;
  scene.add(camera);
  const view = createFullscreenViewport(camera);
  const bytes = new Uint8Array([32, 219, 97, 255, 190, 69, 211, 255]);
  const tex = new Texture({
    width: 2,
    height: 1,
    data: bytes,
    role: "data",
    filter: "nearest",
  });
  const rows = [];
  try {
    for (const profile of [
      "plane",
      "curved",
      "authored",
      "mirrored",
      "flat",
      "missing",
    ]) {
      const geometry = geometryFor(profile);
      try {
        for (const name of names) {
          const { source, material, inputs } = materials(profile, name),
            mesh = new Mesh(geometry, material);
          scene.add(mesh);
          resolveWorldTransforms(scene);
          try {
            for (const [phase, values] of [
              [0.0, 0.0, 0.0, 0, false],
              [0.28, 0.52, 0.58, 0.47, false],
              [0.72, 0.89, 0.93, 1.21, true],
              [1, 0.99, 1, -0.43, false],
            ].entries()) {
              const [r, coat, strength, rotation, mapped] = values;
              source.roughness = r;
              source.clearcoatRoughness = coat;
              source.anisotropy = strength;
              source.anisotropyRotation = rotation;
              source.metalRoughnessMap =
                source.clearcoatRoughnessMap =
                source.anisotropyMap =
                  mapped ? tex : null;
              renderer.render(scene, [view], undefined, target);
              const actual = new Uint8Array(await renderer.readPixels(target));
              const expected = r187(`${profile} ${name}`);
              rows.push({
                profile,
                name,
                phase,
                actual: [...actual],
                expected,
              });
            }
          } finally {
            scene.remove(mesh);
            inputs.dispose();
            material.dispose();
            source.dispose();
          }
        }
      } finally {
        geometry.dispose();
      }
    }
    return rows;
  } finally {
    tex.dispose();
    target.dispose();
    renderer.dispose();
  }
}
window.physicalFrameProbe = physicalFrameProbe;
document.body.dataset.physicalFrame = "ready";
