import * as THREE from "three/webgpu";
import {
  morphColor,
  normalLocal,
  varying,
  vec4,
  vertexColor,
  uniform,
} from "three/tsl";
import { BufferAttribute, parseThreeBufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderMorphBindings,
  bindShaderBufferAttribute,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  MorphWeights,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

function morphGeometry(relative, width, count) {
  const plane = new THREE.PlaneGeometry(0.68, 1.6);
  const geometry = new THREE.BufferGeometry().copy(plane);
  plane.dispose();
  const pos = geometry.getAttribute("position"),
    normal = geometry.getAttribute("normal");
  const color = new THREE.Float32BufferAttribute(
    new Float32Array(pos.count * 4),
    4,
  );
  for (let i = 0; i < pos.count; i++)
    color.setXYZW(i, 0.23 + 0.035 * i, 0.56, 0.28, 0.71);
  geometry.setAttribute("color", color);
  geometry.morphTargetsRelative = relative;
  geometry.morphAttributes.position = [];
  geometry.morphAttributes.normal = [];
  geometry.morphAttributes.color = [];
  for (let k = 0; k < count; k++) {
    const p = new THREE.Float32BufferAttribute(
      new Float32Array(pos.count * 3),
      3,
    );
    const n = p.clone();
    const c = new THREE.Float32BufferAttribute(
      new Float32Array(pos.count * width),
      width,
    );
    for (let i = 0; i < pos.count; i++) {
      for (let j = 0; j < 3; j++) {
        p.setComponent(
          i,
          j,
          (relative ? 0 : pos.getComponent(i, j)) +
            (j === 0 ? (k % 2 ? -0.19 : 0.14) + 0.018 * k : 0),
        );
        n.setComponent(
          i,
          j,
          (relative ? 0 : normal.getComponent(i, j)) +
            (j === 0 ? (k + 1) * 0.09 : j === 1 ? 0.13 : -0.18),
        );
      }
      for (let j = 0; j < width; j++)
        c.setComponent(
          i,
          j,
          (relative ? 0 : color.getComponent(i, j)) +
            (((j + k) % 3) - 1) * 0.14 +
            0.025 * i,
        );
    }
    geometry.morphAttributes.position.push(p);
    geometry.morphAttributes.normal.push(n);
    geometry.morphAttributes.color.push(c);
  }
  return geometry;
}

window.morphProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const target = new RenderTarget({ width: 64, height: 1 }),
    other = new THREE.RenderTarget(64, 1);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const refCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = refCamera.position.z = 2;
  const rows = [];
  try {
    for (const [name, relative, width, instanced, count] of [
      ["absoluteRGB", false, 3, false, 2],
      ["relativeRGBA", true, 4, false, 2],
      ["absoluteRGBA", false, 4, false, 4],
      ["relativeRGBInstances", true, 3, true, 2],
    ]) {
      const refGeometry = morphGeometry(relative, width, count),
        geometry = parseThreeBufferGeometry(refGeometry.toJSON()).geometry;
      const b = new NodeMaterialBuilder(),
        mode = b.uniform("morphMode", "float"),
        refMode = uniform(0);
      const perInstance = new BufferAttribute(
        new Float32Array(8),
        4,
        false,
        "instance",
      );
      const weights = instanced
        ? bindShaderBufferAttribute(b, geometry, "instanceWeights", perInstance)
        : undefined;
      const bindings = new ShaderMorphBindings(b, geometry, weights);
      let offset = bindings.position().subtract(b.attribute("position"));
      if (instanced) {
        geometry.drawRange.instanceCount = 2;
        offset = offset.add(
          bindShaderBufferAttribute(
            b,
            geometry,
            "instanceShift",
            new BufferAttribute(
              new Float32Array([-0.5, 0, 0, 0.5, 0, 0]),
              3,
              false,
              "instance",
            ),
          ),
        );
      }
      b.output.positionOffset = offset;
      const authored = [0.48, 0.29, 0.38, 0.57];
      const localNormal = bindings.normal();
      b.output.color = mode.compare("==", 2).choose(
        b.vec4(
          b
            .interpolate(instanced ? localNormal.normalize() : localNormal)
            .multiply(0.35)
            .add(0.37),
          1,
        ),
        mode
          .compare("==", 1)
          .choose(bindings.color(b.constant(authored)), bindings.color()),
      );
      const material = b.build(),
        refMaterial = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
      refMaterial.fragmentNode = refMode
        .equal(2)
        .select(
          vec4(varying(normalLocal).mul(0.35).add(0.37), 1),
          refMode
            .equal(1)
            .select(morphColor(vec4(...authored)), morphColor(vertexColor())),
        );
      setShaderDrawHooks(material, bindings.hooks);
      const scene = new Scene(),
        refScene = new THREE.Scene();
      const storage = [new MorphWeights(count), new MorphWeights(count)];
      const refMeshes = [];
      const refInstance = instanced
        ? new THREE.InstancedMesh(refGeometry, refMaterial, 2)
        : undefined;
      if (refInstance) {
        refScene.add(refInstance);
        scene.add(new Mesh(geometry, material));
      }
      for (let i = 0; i < 2; i++) {
        const refMesh = new THREE.Mesh(refGeometry, refMaterial);
        refMeshes.push(refMesh);
        const x = i - 0.5;
        if (refInstance)
          refInstance.setMatrixAt(
            i,
            new THREE.Matrix4().makeTranslation(x, 0, 0),
          );
        else {
          const mesh = new Mesh(geometry, material);
          mesh.addComponent(storage[i]);
          scene.add(mesh);
          refScene.add(refMesh);
          mesh.position.set(x, 0, 0);
          refMesh.position.x = x;
        }
      }
      try {
        for (let phase = 0; phase < 4; phase++) {
          for (let i = 0; i < 2; i++) {
            const values =
              phase === 0
                ? [0, 0, 0, 0]
                : phase === 1
                  ? [0.45 + i * 0.27, 0.13, 0, 0.25]
                  : phase === 2
                    ? [-0.25, 0.65 - i * 0.29, 0.41, 0.08]
                    : [1.16 - i * 0.83, -0.12, 0.06, 0.29];
            storage[i].weights.set(values.slice(0, count));
            refMeshes[i].morphTargetInfluences.splice(
              0,
              count,
              ...values.slice(0, count),
            );
            if (refInstance) {
              perInstance.array.set(values, i * 4);
              refInstance.setMorphAt(i, refMeshes[i]);
            }
          }
          perInstance.markDirty();
          if (refInstance) refInstance.morphTexture.needsUpdate = true;
          for (let channel = 0; channel < 3; channel++) {
            material.setUniform("morphMode", channel);
            refMode.value = channel;
            resolveWorldTransforms(scene);
            renderer.render(
              scene,
              [
                {
                  ...createFullscreenViewport(camera),
                  clearColor: [0, 0, 0, 0],
                },
              ],
              undefined,
              target,
            );
            reference.setRenderTarget(other);
            reference.render(refScene, refCamera);
            const actual = new Uint8Array(await renderer.readPixels(target));
            const expected = await reference.readRenderTargetPixelsAsync(
              other,
              0,
              0,
              64,
              1,
            );
            for (const x of [3, 9, 16, 25, 30, 35, 41, 48, 57, 62])
              rows.push({
                name,
                phase,
                channel,
                x,
                actual: [...actual.slice(4 * x, 4 * x + 4)],
                expected: [...expected.slice(4 * x, 4 * x + 4)],
              });
          }
        }
      } finally {
        setShaderDrawHooks(material, null);
        bindings.dispose();
        geometry.dispose();
        refGeometry.dispose();
        material.dispose();
        refMaterial.dispose();
        refInstance?.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    other.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.morphReady = "yes";
