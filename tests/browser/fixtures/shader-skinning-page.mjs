import { CpuSkinning, parseThreeBufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderVelocityBindings,
  ShaderMorphBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  Bone,
  Skeleton,
  MorphWeights,
  Scene,
  OrthographicCamera,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
  WebgpuSkinningCompute,
} from "@fourjs/render-webgpu";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-skinning-page.json" with { type: "json" };

function rigs(scene, geo, material, x) {
  const mesh = new Mesh(geo, material);
  const bones = [new Bone(), new Bone()];
  mesh.add(bones[0]);
  bones[0].add(bones[1]);
  mesh.position.set(x, 0, 0);
  bones[1].position.set(0.08, 0.12, 0);
  scene.add(mesh);
  resolveWorldTransforms(scene);
  // The bind pose: the identity, and the inverse of the second bone's offset.
  // prettier-ignore
  const inverse = new Float32Array([
    1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  0, 0, 0, 1,
    1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  -0.08, -0.12, 0, 1,
  ]);
  mesh.skeleton = new Skeleton(bones, inverse);
  const morph = new MorphWeights(1);
  mesh.addComponent(morph);
  return { mesh, bones, morph };
}

window.skinningProbe = async (gpu) => {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 64, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const geo = parseThreeBufferGeometry(r187("geometry")).geometry;
  const b = new NodeMaterialBuilder(),
    mode = b.uniform("skinMode", "float");
  const morph = new ShaderMorphBindings(b, geo);
  const pick = (v) => b.vec4(b.interpolate(v).multiply(0.35).add(0.46), 1);
  b.output.color = mode
    .compare("==", 1)
    .choose(
      pick(b.attribute("normal")),
      mode
        .compare("==", 2)
        .choose(
          pick(b.attribute("tangent").swizzle("xyz")),
          mode
            .compare("==", 3)
            .choose(morph.color(), pick(b.attribute("position"))),
        ),
    );
  const material = b.build();
  setShaderDrawHooks(material, morph.hooks);
  const scene = new Scene(),
    meshes = [-0.5, 0.5].map((x) => rigs(scene, geo, material, x));
  const cpu = new CpuSkinning(geo),
    gpuSkin = gpu
      ? new WebgpuSkinningCompute(renderer, meshes[0].mesh)
      : undefined;
  const rows = [];
  const pose = (phase, currentOnly = true) => {
    for (const [index, rig] of meshes.entries()) {
      const p = phase * (index ? -0.7 : 1);
      for (let k = 0; k < 2; k++) {
        const x = k ? 0.08 + 0.048 * p : 0.045 * p,
          y = k ? 0.12 : -0.012 * p;
        rig.bones[k].position.set(x, y, 0);
        const a = p * (k ? 0.13 : -0.06);
        rig.bones[k].rotation.set(0, 0, Math.sin(a / 2), Math.cos(a / 2));
        const sx = 1 + p * 0.09,
          sy = 1 - p * 0.045,
          sz = 1 + p * 0.06;
        rig.bones[k].scale.set(sx, sy, sz);
      }
      rig.morph.weights[0] =
        currentOnly && phase === 2 ? (index ? -0.3 : 0.65) : 0;
    }
    resolveWorldTransforms(scene);
  };
  try {
    for (let phase = 0; phase < 4; phase++) {
      pose(phase);
      for (let channel = 0; channel < 4; channel++) {
        material.setUniform("skinMode", channel);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0] }],
          undefined,
          target,
        );
        const actual = new Uint8Array(await renderer.readPixels(target)),
          expected = r187("surface");
        for (const x of [3, 9, 16, 25, 30, 35, 41, 48, 57, 62])
          rows.push({
            name: "surface",
            phase,
            channel,
            x,
            actual: [...actual.slice(4 * x, 4 * x + 4)],
            expected: [...expected.slice(4 * x, 4 * x + 4)],
          });
      }
    }
    for (let phase = 0; phase < 4; phase++) {
      pose(phase);
      // The compute accessor skins the authored position buffer. The node material above applies morphs first.
      const expected = r187("compute");
      const refStride = expected.length / geo.vertexCount;
      const mesh = meshes[0].mesh;
      mesh.skeleton.update(mesh);
      const actual = gpuSkin
        ? new Float32Array(await renderer.readComputeBuffer(gpuSkin.compute()))
        : cpu.update(mesh.skeleton.jointMatrices).positions;
      const stride = actual.length / geo.vertexCount;
      for (let v = 0; v < geo.vertexCount; v++)
        rows.push({
          name: "compute",
          phase,
          channel: -1,
          x: v,
          actual: [...actual.slice(v * stride, v * stride + 3)],
          expected: [...expected.slice(v * refStride, v * refStride + 3)],
        });
    }
    const motion = new NodeMaterialBuilder(),
      binding = new ShaderVelocityBindings(motion);
    motion.output.color = motion.vec4(
      binding.readSkinned().multiply(1.34).add(0.48),
      0.24,
      1,
    );
    const motionMaterial = motion.build();
    setShaderDrawHooks(motionMaterial, binding.hooks);
    for (const rig of meshes) {
      rig.mesh.material = motionMaterial;
    }
    pose(0);
    try {
      for (let phase = 0; phase < 4; phase++) {
        pose(phase, false);
        // r187 updates skeleton history once per animation frame, even across distinct render calls.
        await new Promise((done) => requestAnimationFrame(done));
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        const actual = new Uint8Array(await renderer.readPixels(target)),
          expected = r187("velocity");
        for (const x of [3, 9, 16, 25, 30, 35, 41, 48, 57, 62]) {
          rows.push({
            name: "velocity",
            phase,
            channel: 3,
            x,
            actual: [...actual.slice(4 * x, 4 * x + 4)],
            expected: [...expected.slice(4 * x, 4 * x + 4)],
          });
        }
      }
    } finally {
      setShaderDrawHooks(motionMaterial, null);
      motionMaterial.dispose();
    }
    return rows;
  } finally {
    gpuSkin?.dispose();
    cpu.dispose();
    for (const rig of meshes) {
      rig.mesh.dispose();
    }
    setShaderDrawHooks(material, null);
    morph.dispose();
    material.dispose();
    geo.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.skinningReady = "yes";
