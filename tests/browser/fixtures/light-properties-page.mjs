import * as THREE from "three/webgpu";
import {
  lightPosition,
  lightViewPosition,
  lightTargetPosition,
  lightTargetDirection,
  lightProjectionUV,
  lightShadowMatrix,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import { parseThreeObject } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderLightBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";

window.lightPropertyProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const target = new RenderTarget({ width: 64, height: 4 }),
    referenceTarget = new THREE.RenderTarget(64, 4);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    referenceCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const geometry = planeGeometry({ width: 5, height: 5 }),
    referenceGeometry = new THREE.PlaneGeometry(5, 5);
  const rows = [];
  try {
    for (const light of [
      new THREE.PointLight(),
      new THREE.SpotLight(),
      new THREE.DirectionalLight(),
    ]) {
      const scene = new THREE.Scene(),
        parent = new THREE.Group(),
        targetParent = new THREE.Group();
      parent.position.set(0.15, -0.3, 0.2);
      targetParent.position.set(-0.3, 0.15, 0.2);
      light.position.set(1, 2, 3);
      parent.add(light);
      scene.add(parent, targetParent);
      light.shadow.mapSize.set(16, 16);
      light.shadow.camera.near = 0.4;
      light.shadow.camera.far = 14;
      light.shadow.camera.updateProjectionMatrix();
      if (light.target) {
        light.target.position.set(-0.2, 0.4, -0.7);
        targetParent.add(light.target);
      }
      if (light.isSpotLight) {
        light.angle = 0.62;
        light.distance = 10;
        light.shadow.focus = 0.85;
        light.shadow.aspect = 1.3;
      }
      if (light.isDirectionalLight) {
        Object.assign(light.shadow.camera, {
          left: -2.2,
          right: 3.1,
          top: 2.6,
          bottom: -1.1,
        });
        light.shadow.camera.updateProjectionMatrix();
      }
      if (light.isPointLight) light.castShadow = true;
      scene.updateMatrixWorld(true);
      const asset = parseThreeObject(scene.toJSON());
      const emitter = asset.nodes.get(light.uuid),
        builder = new NodeMaterialBuilder(),
        binding = new ShaderLightBindings(builder, emitter);
      const mode = builder.uniform("lightMode", "float"),
        referenceMode = uniform(0),
        sample = [0.3, -0.1, 0.4];
      const modes = [];
      const push3 = (label, value, expected) =>
        modes.push([label, builder.vec4(value, 1), vec4(expected, 1)]);
      push3("position", binding.read("position"), lightPosition(light));
      push3(
        "viewPosition",
        binding.read("viewPosition"),
        lightViewPosition(light),
      );
      if (light.target) {
        push3(
          "targetPosition",
          binding.read("targetPosition"),
          lightTargetPosition(light),
        );
        push3(
          "targetDirection",
          binding.read("targetDirection"),
          lightTargetDirection(light),
        );
      }
      const matrix = binding.read("shadowMatrix"),
        referenceMatrix = lightShadowMatrix(light);
      for (let i = 0; i < 4; i++) {
        const basis = [0, 1, 2, 3].map((j) => Number(i === j));
        modes.push([
          "matrix" + i,
          matrix.multiply(basis),
          referenceMatrix.mul(vec4(...basis)),
        ]);
      }
      push3(
        "project",
        binding.projectionUV(builder.constant(sample)),
        lightProjectionUV(light, vec3(...sample)),
      );
      push3("projectMesh", binding.projectionUV(), lightProjectionUV(light));
      let selected = modes[0][1],
        referenceSelected = modes[0][2];
      for (let i = 1; i < modes.length; i++) {
        selected = mode.compare("==", i).choose(modes[i][1], selected);
        referenceSelected = referenceMode
          .equal(i)
          .select(modes[i][2], referenceSelected);
      }
      builder.output.color = selected
        .divide(selected.abs().add(1))
        .multiply(0.45)
        .add(0.5);
      const material = builder.build(),
        referenceMaterial = new THREE.MeshBasicNodeMaterial();
      referenceMaterial.fragmentNode = referenceSelected
        .div(referenceSelected.abs().add(1))
        .mul(0.45)
        .add(0.5);
      const mesh = new Mesh(geometry, material),
        referenceMesh = new THREE.Mesh(referenceGeometry, referenceMaterial);
      mesh.position.x = referenceMesh.position.x = 0.21;
      asset.root.add(mesh);
      scene.add(referenceMesh);
      setShaderDrawHooks(material, { material: binding.update });
      // A lit receiver activates the point light's six-face shadow pass on Three's render path.
      const helperMaterial = new THREE.MeshStandardNodeMaterial();
      const receiver = new THREE.Mesh(referenceGeometry, helperMaterial);
      receiver.position.z = -0.8;
      receiver.receiveShadow = receiver.castShadow = true;
      scene.add(receiver);
      reference.shadowMap.enabled = Boolean(light.isPointLight);
      try {
        for (let phase = 0; phase < 2; phase++) {
          if (phase) {
            light.position.set(-0.3, 1.1, 1.9);
            parent.position.set(0.32, -0.15, 0.4);
            if (light.target) light.target.position.set(0.1, -0.4, 0.3);
          }
          emitter.position.copy(light.position);
          asset.nodes.get(parent.uuid).position.copy(parent.position);
          if (light.target)
            asset.nodes
              .get(light.target.uuid)
              .position.copy(light.target.position);
          camera.position.set(phase ? 0.15 : -0.12, phase ? 0.1 : -0.05, 2);
          referenceCamera.position.copy(camera.position);
          const rotation = phase ? 0.17 : -0.08;
          referenceCamera.rotation.z = rotation;
          camera.rotation.setFromAxisAngle({ x: 0, y: 0, z: 1 }, rotation);
          resolveWorldTransforms(asset.root);
          const activeCamera = referenceCamera.clone();
          if (light.isPointLight) {
            // r187 computes a point shadow's local-space matrix during its six shadow draws. A new view gives the moved light a fresh shadow pass before sampling its matrix.
            reference.setRenderTarget(referenceTarget);
            reference.render(scene, activeCamera);
            await reference.readRenderTargetPixelsAsync(
              referenceTarget,
              0,
              0,
              1,
              1,
            );
          }
          for (const [i, [label]] of modes.entries()) {
            material.setUniform("lightMode", i);
            referenceMode.value = i;
            renderer.render(
              asset.root,
              [createFullscreenViewport(camera)],
              undefined,
              target,
            );
            reference.setRenderTarget(referenceTarget);
            reference.render(scene, activeCamera);
            const pixels = new Uint8Array(await renderer.readPixels(target)),
              other = await reference.readRenderTargetPixelsAsync(
                referenceTarget,
                0,
                0,
                64,
                4,
              );
            for (const [x, y] of [
              [17, 1],
              [37, 2],
            ]) {
              // Native readback uses bottom-left coordinates on both backends. Three's WebGPU target stores row zero at the top.
              const offset = (y * 64 + x) * 4,
                referenceOffset = ((gpu ? 3 - y : y) * 64 + x) * 4;
              rows.push({
                kind: light.type,
                label,
                phase,
                x,
                y,
                actual: [...pixels.slice(offset, offset + 4)],
                expected: [
                  ...other.slice(referenceOffset, referenceOffset + 4),
                ],
              });
            }
          }
        }
      } finally {
        setShaderDrawHooks(material, null);
        material.dispose();
        referenceMaterial.dispose();
        helperMaterial.dispose();
        light.dispose();
        asset.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    referenceTarget.dispose();
    geometry.dispose();
    referenceGeometry.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.lightProperties = "ready";
