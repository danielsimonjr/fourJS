import * as THREE from "three/webgpu";
import {
  Fn,
  attributeArray,
  computeSkinning,
  morphColor,
  vertexColor,
  instanceIndex,
  mrt,
  output,
  velocity,
  normalLocal,
  tangentLocal,
  positionLocal,
  varying,
  uniform,
  vec4,
} from "three/tsl";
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

function inputs() {
  const plane = new THREE.PlaneGeometry(0.69, 1.8),
    geometry = new THREE.BufferGeometry().copy(plane);
  plane.dispose();
  const n = geometry.getAttribute("position").count,
    floats = (w) =>
      new THREE.Float32BufferAttribute(new Float32Array(n * w), w);
  const joints = new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4),
    weights = floats(4),
    tangent = floats(4),
    normal = floats(3),
    delta = floats(3),
    color = floats(4),
    colorDelta = floats(4);
  for (let i = 0; i < n; i++) {
    joints.setXYZW(i, 0, 1, 0, 1);
    const w = 0.17 + 0.06 * i;
    weights.setXYZW(i, 1 - w - 0.2, w, 0.11, 0.09);
    normal.setXYZ(i, 0.15, 0.25, 0.957);
    tangent.setXYZW(i, 0.81, 0.14, 0.16, -1);
    delta.setXYZ(i, 0.16, 0, 0.036);
    color.setXYZW(i, 0.28, 0.49, 0.58, 0.74);
    colorDelta.setXYZW(i, 0.09, -0.16, 0.21, -0.29);
  }
  geometry.setAttribute("color", color);
  geometry.morphAttributes.color = [colorDelta];
  geometry.setAttribute("normal", normal);
  geometry.setAttribute("tangent", tangent);
  geometry.setAttribute("skinIndex", joints);
  geometry.setAttribute("skinWeight", weights);
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [delta];
  return geometry;
}

function rigs(
  scene,
  refScene,
  geo,
  referenceGeometry,
  material,
  referenceMaterial,
  x,
) {
  const mesh = new Mesh(geo, material),
    refMesh = new THREE.SkinnedMesh(referenceGeometry, referenceMaterial);
  const bones = [new Bone(), new Bone()],
    refBones = [new THREE.Bone(), new THREE.Bone()];
  mesh.add(bones[0]);
  bones[0].add(bones[1]);
  refMesh.add(refBones[0]);
  refBones[0].add(refBones[1]);
  mesh.position.set(x, 0, 0);
  refMesh.position.x = x;
  bones[1].position.set(0.08, 0.12, 0);
  refBones[1].position.set(0.08, 0.12, 0);
  scene.add(mesh);
  refScene.add(refMesh);
  resolveWorldTransforms(scene);
  refScene.updateMatrixWorld(true);
  const inverse = new Float32Array(32);
  new THREE.Matrix4().toArray(inverse, 0);
  new THREE.Matrix4().makeTranslation(-0.08, -0.12, 0).toArray(inverse, 16);
  mesh.skeleton = new Skeleton(bones, inverse);
  refMesh.bind(new THREE.Skeleton(refBones));
  const morph = new MorphWeights(1);
  mesh.addComponent(morph);
  return { mesh, refMesh, bones, refBones, morph };
}

window.skinningProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const target = new RenderTarget({ width: 64, height: 1 }),
    rt = new THREE.RenderTarget(64, 1);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    refCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = refCamera.position.z = 2;
  const referenceGeometry = inputs(),
    geo = parseThreeBufferGeometry(referenceGeometry.toJSON()).geometry;
  const b = new NodeMaterialBuilder(),
    mode = b.uniform("skinMode", "float"),
    refMode = uniform(0);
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
  const material = b.build(),
    refMaterial = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  setShaderDrawHooks(material, morph.hooks);
  const refPick = (v) => vec4(varying(v).mul(0.35).add(0.46), 1);
  refMaterial.fragmentNode = refMode
    .equal(1)
    .select(
      refPick(normalLocal),
      refMode
        .equal(2)
        .select(
          refPick(tangentLocal),
          refMode
            .equal(3)
            .select(morphColor(vertexColor()), refPick(positionLocal)),
        ),
    );
  const scene = new Scene(),
    refScene = new THREE.Scene(),
    meshes = [-0.5, 0.5].map((x) =>
      rigs(scene, refScene, geo, referenceGeometry, material, refMaterial, x),
    );
  const cpu = new CpuSkinning(geo),
    gpuSkin = gpu
      ? new WebgpuSkinningCompute(renderer, meshes[0].mesh)
      : undefined;
  const referenceStorage = attributeArray(geo.vertexCount, "vec3");
  const kernel = Fn(() => {
    const at = referenceStorage.element(instanceIndex);
    at.assign(computeSkinning(meshes[0].refMesh));
  })().compute(geo.vertexCount);
  const rows = [];
  const pose = (phase, currentOnly = true) => {
    for (const [index, rig] of meshes.entries()) {
      const p = phase * (index ? -0.7 : 1);
      for (let k = 0; k < 2; k++) {
        const x = k ? 0.08 + 0.048 * p : 0.045 * p,
          y = k ? 0.12 : -0.012 * p;
        rig.bones[k].position.set(x, y, 0);
        rig.refBones[k].position.set(x, y, 0);
        const a = p * (k ? 0.13 : -0.06);
        rig.bones[k].rotation.set(0, 0, Math.sin(a / 2), Math.cos(a / 2));
        rig.refBones[k].rotation.z = a;
        const sx = 1 + p * 0.09,
          sy = 1 - p * 0.045,
          sz = 1 + p * 0.06;
        rig.bones[k].scale.set(sx, sy, sz);
        rig.refBones[k].scale.set(sx, sy, sz);
      }
      rig.morph.weights[0] = rig.refMesh.morphTargetInfluences[0] =
        currentOnly && phase === 2 ? (index ? -0.3 : 0.65) : 0;
    }
    resolveWorldTransforms(scene);
    refScene.updateMatrixWorld(true);
    if (currentOnly) for (const rig of meshes) rig.refMesh.skeleton.update();
  };
  try {
    for (let phase = 0; phase < 4; phase++) {
      pose(phase);
      for (let channel = 0; channel < 4; channel++) {
        material.setUniform("skinMode", channel);
        refMode.value = channel;
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0] }],
          undefined,
          target,
        );
        reference.setRenderTarget(rt);
        reference.render(refScene, refCamera);
        const actual = new Uint8Array(await renderer.readPixels(target)),
          expected = await reference.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            64,
            1,
          );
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
      let expected;
      if (gpu) {
        await reference.compute(kernel);
        expected = new Float32Array(
          await reference.getArrayBufferAsync(referenceStorage.value),
        );
      } else {
        expected = new Float32Array(geo.vertexCount * 3);
        const point = new THREE.Vector3();
        for (let i = 0; i < geo.vertexCount; i++) {
          point.fromBufferAttribute(
            referenceGeometry.getAttribute("position"),
            i,
          );
          meshes[0].refMesh
            .applyBoneTransform(i, point)
            .toArray(expected, i * 3);
        }
      }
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
    const motionMaterial = motion.build(),
      refMotionMaterial = new THREE.MeshBasicNodeMaterial();
    const mrtTarget = new THREE.RenderTarget(64, 1, { count: 2 });
    mrtTarget.textures[0].name = "output";
    mrtTarget.textures[1].name = "velocity";
    const refOutputs = mrt({
      output,
      velocity: vec4(velocity.mul(1.34).add(0.48), 0.24, 1),
    });
    setShaderDrawHooks(motionMaterial, binding.hooks);
    for (const rig of meshes) {
      rig.mesh.material = motionMaterial;
      rig.refMesh.material = refMotionMaterial;
    }
    pose(0);
    reference.setMRT(refOutputs);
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
        reference.setRenderTarget(mrtTarget);
        reference.render(refScene, refCamera);
        const actual = new Uint8Array(await renderer.readPixels(target)),
          expected = await reference.readRenderTargetPixelsAsync(
            mrtTarget,
            0,
            0,
            64,
            1,
            1,
          );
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
      reference.setMRT(null);
      setShaderDrawHooks(motionMaterial, null);
      motionMaterial.dispose();
      refMotionMaterial.dispose();
      mrtTarget.dispose();
    }
    return rows;
  } finally {
    gpuSkin?.dispose();
    cpu.dispose();
    kernel.dispose();
    for (const rig of meshes) {
      rig.mesh.dispose();
      rig.refMesh.skeleton.dispose();
    }
    setShaderDrawHooks(material, null);
    morph.dispose();
    material.dispose();
    refMaterial.dispose();
    geo.dispose();
    referenceGeometry.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.skinningReady = "yes";
