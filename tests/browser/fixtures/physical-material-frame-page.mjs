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
import * as T from "three/webgpu";
import {
  alphaT,
  anisotropy,
  anisotropyB,
  anisotropyT,
  clearcoatRoughness,
  materialAnisotropy,
  roughness,
  vec3,
  vec4,
} from "three/tsl";

const terms = {
  roughness,
  clearcoatRoughness,
  anisotropy,
  alphaT,
  anisotropyT,
  anisotropyB,
};
const width = 4,
  height = 2;
function geometries(profile) {
  const reference = new T.PlaneGeometry(2, 2);
  const normal = reference.attributes.normal,
    uv = reference.attributes.uv;
  if (profile === "missing") reference.deleteAttribute("normal");
  else if (profile !== "plane") {
    for (let i = 0; i < normal.count; i++) {
      const x = uv.getX(i) * 0.54 - 0.13,
        y = uv.getY(i) * 0.32 - 0.08,
        inv = 1 / Math.hypot(x, y, 1);
      normal.setXYZ(i, x * inv, y * inv, inv);
    }
  }
  if (profile === "authored")
    reference.setAttribute(
      "tangent",
      new T.Float32BufferAttribute(
        Array.from({ length: normal.count }, () => [0.8, 0.6, 0, -1]).flat(),
        4,
      ),
    );
  if (profile === "mirrored")
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), uv.getY(i));
  const geometry = new BufferGeometry({
    positions: reference.attributes.position.array,
    normals: reference.attributes.normal?.array,
    tangents: reference.attributes.tangent?.array,
    uvs: uv.array,
    indices: reference.index.array,
  });
  return [geometry, reference];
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
  const material = b.build(),
    reference = new T.MeshPhysicalNodeMaterial();
  reference.flatShading = source.flatShading;
  reference.clearcoat = 0.8;
  reference.anisotropyNode = materialAnisotropy;
  reference.outputNode = vec4(vec3(terms[name]).mul(0.231).add(0.421), 1);
  setShaderDrawHooks(material, { object: inputs.update });
  return { source, material, reference, inputs };
}
export async function physicalFrameProbe(gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await renderer.initialize({ canvas: document.createElement("canvas") });
  await ref.init();
  const target = new RenderTarget({ width, height }),
    rt = new T.RenderTarget(width, height);
  ref.setRenderTarget(rt);
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  scene.add(camera);
  rs.add(rc);
  const view = createFullscreenViewport(camera);
  const bytes = new Uint8Array([32, 219, 97, 255, 190, 69, 211, 255]);
  const tex = new Texture({
      width: 2,
      height: 1,
      data: bytes,
      role: "data",
      minFilter: "nearest",
      magFilter: "nearest",
    }),
    other = new T.DataTexture(bytes, 2, 1, T.RGBAFormat);
  other.colorSpace = T.NoColorSpace;
  other.needsUpdate = true;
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
      const [geometry, rg] = geometries(profile);
      try {
        for (const name of Object.keys(terms)) {
          const { source, material, reference, inputs } = materials(
              profile,
              name,
            ),
            mesh = new Mesh(geometry, material),
            bm = new T.Mesh(rg, reference);
          scene.add(mesh);
          rs.add(bm);
          resolveWorldTransforms(scene);
          try {
            for (const [phase, values] of [
              [0.0, 0.0, 0.0, 0, false],
              [0.28, 0.52, 0.58, 0.47, false],
              [0.72, 0.89, 0.93, 1.21, true],
              [1, 0.99, 1.4, -0.43, false],
            ].entries()) {
              const [r, coat, strength, rotation, mapped] = values;
              source.roughness = reference.roughness = r;
              source.clearcoatRoughness = reference.clearcoatRoughness = coat;
              source.anisotropy = reference.anisotropy = strength;
              source.anisotropyRotation = reference.anisotropyRotation =
                rotation;
              source.metalRoughnessMap =
                source.clearcoatRoughnessMap =
                source.anisotropyMap =
                  mapped ? tex : null;
              reference.roughnessMap =
                reference.clearcoatRoughnessMap =
                reference.anisotropyMap =
                  mapped ? other : null;
              reference.needsUpdate = true;
              renderer.render(scene, [view], undefined, target);
              ref.render(rs, rc);
              const actual = new Uint8Array(await renderer.readPixels(target));
              const raw = await ref.readRenderTargetPixelsAsync(
                  rt,
                  0,
                  0,
                  width,
                  height,
                ),
                expected = [];
              for (let y = 0; y < height; y++)
                for (let x = 0; x < width; x++) {
                  const pos = ((gpu ? height - 1 - y : y) * width + x) * 4;
                  expected.push(...raw.slice(pos, pos + 4));
                }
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
            rs.remove(bm);
            inputs.dispose();
            material.dispose();
            source.dispose();
            reference.dispose();
          }
        }
      } finally {
        geometry.dispose();
        rg.dispose();
      }
    }
    return rows;
  } finally {
    other.dispose();
    tex.dispose();
    rt.dispose();
    target.dispose();
    renderer.dispose();
    await ref.dispose();
  }
}
window.physicalFrameProbe = physicalFrameProbe;
document.body.dataset.physicalFrame = "ready";
