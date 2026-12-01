import * as THREE from "three/webgpu";
import {
  backgroundIntensity,
  backgroundBlurriness,
  backgroundRotation,
  uniform,
  vec4,
} from "three/tsl";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  Texture,
  ShaderBackgroundBindings,
  setShaderDrawHooks,
  setCubeBackground,
  setSceneTextureBackground,
  setSceneBackgroundColor,
  setSceneBackgroundDefaults,
} from "@fourjs/render";
import {
  Scene,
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

window.backgroundPropertyProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const scene = new Scene(),
    referenceScene = new THREE.Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    referenceCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = referenceCamera.position.z = 2;
  const target = new RenderTarget({ width: 64, height: 1 }),
    referenceTarget = new THREE.RenderTarget(64, 1);
  const geometry = planeGeometry({ width: 2, height: 2 }),
    referenceGeometry = new THREE.PlaneGeometry(2, 2);
  const builder = new NodeMaterialBuilder(),
    background = new ShaderBackgroundBindings(builder);
  const axis = builder.uniform("axis", "vec4"),
    mode = builder.uniform("mode", "float");
  builder.output.color = mode.choose(
    builder.vec4(
      background.read("intensity").divide(4),
      background.read("blurriness"),
      0.25,
      1,
    ),
    background.read("rotation").multiply(axis).multiply(0.4).add(0.5),
  );
  const material = builder.build(),
    referenceMaterial = new THREE.MeshBasicNodeMaterial(),
    referenceAxis = uniform(new THREE.Vector4()),
    referenceMode = uniform(0);
  setShaderDrawHooks(material, { material: background.update });
  referenceMaterial.fragmentNode = referenceMode
    .greaterThan(0)
    .select(
      vec4(backgroundIntensity.div(4), backgroundBlurriness, 0.25, 1),
      backgroundRotation.mul(referenceAxis).mul(0.4).add(0.5),
    );
  scene.add(new Mesh(geometry, material));
  referenceScene.add(new THREE.Mesh(referenceGeometry, referenceMaterial));
  resolveWorldTransforms(scene);
  const pixels = new Uint8Array([52, 81, 17, 255]),
    flat = new Texture({ width: 1, height: 1, data: pixels });
  const faces = Array.from({ length: 6 }, () => pixels.slice()),
    cube = new Texture({
      width: 1,
      height: 1,
      dimension: "cube",
      data: Uint8Array.from(faces.flatMap((face) => Array.from(face))),
    });
  const referenceFlat = new THREE.DataTexture(pixels, 1, 1),
    faceMaps = faces.map((f) => new THREE.DataTexture(f, 1, 1)),
    referenceCube = new THREE.CubeTexture(faceMaps);
  referenceFlat.needsUpdate = referenceCube.needsUpdate = true;
  const rows = [];
  try {
    for (const [name, intensity, blur, x, y, z, order] of [
      ["default", 1, 0, 0, 0, 0, "XYZ"],
      ["empty", 1.8, 0.2, 0.5, 0.4, -0.6, "XYZ"],
      ["color", 0.4, 0.7, 0.3, 0.2, 0.8, "ZYX"],
      ["mapped", 1.7, 0.35, 0.4, -0.55, 0.2, "XYZ"],
      ["changed", 0.85, 0.6, -0.7, 0.1, 0.6, "YZX"],
      ["uv", 2.4, 0.3, 0.3, 0.2, 0.9, "ZXY"],
      ["revealed", 0.85, 0.6, -0.7, 0.1, 0.6, "YZX"],
      ["cleared", 0.65, 0, 0.4, 0.3, 0.1, "XZY"],
    ]) {
      referenceScene.backgroundIntensity = intensity;
      referenceScene.backgroundBlurriness = blur;
      referenceScene.backgroundRotation.set(x, y, z, order);
      if (
        name === "empty" ||
        name === "color" ||
        name === "uv" ||
        name === "cleared"
      )
        setSceneBackgroundDefaults(scene, { intensity, blurriness: blur });
      if (name === "color") {
        setSceneBackgroundColor(scene, [0.1, 0.1, 0.1]);
        referenceScene.background = new THREE.Color(0.1, 0.1, 0.1);
      }
      if (name === "mapped" || name === "changed") {
        setCubeBackground(scene, cube, {
          intensity,
          blurriness: blur,
          rotation: { x, y, z, order },
        });
        referenceScene.background = referenceCube;
      }
      if (name === "uv") {
        setSceneTextureBackground(scene, flat, { intensity });
        referenceScene.background = referenceFlat;
      }
      if (name === "revealed") {
        setSceneTextureBackground(scene, null);
        referenceScene.background = referenceCube;
      }
      if (name === "cleared") {
        setCubeBackground(scene, null);
        setSceneBackgroundColor(scene, null);
        referenceScene.background = null;
      }
      for (let column = -1; column < 4; column++) {
        const basis = [0, 1, 2, 3].map((i) => Number(i === column));
        material.setUniform("axis", basis);
        referenceAxis.value.fromArray(basis);
        material.setUniform("mode", Number(column === -1));
        referenceMode.value = Number(column === -1);
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        reference.setRenderTarget(referenceTarget);
        reference.render(referenceScene, referenceCamera);
        const actual = new Uint8Array(await renderer.readPixels(target)),
          expected = await reference.readRenderTargetPixelsAsync(
            referenceTarget,
            0,
            0,
            64,
            1,
          );
        rows.push({
          name,
          column,
          actual: [...actual.slice(128, 132)],
          expected: [...expected.slice(128, 132)],
        });
      }
    }
    return rows;
  } finally {
    setShaderDrawHooks(material, null);
    for (const resource of [
      target,
      referenceTarget,
      geometry,
      referenceGeometry,
      material,
      referenceMaterial,
      cube,
      flat,
      referenceFlat,
      referenceCube,
      ...faceMaps,
    ])
      resource.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.backgroundProperties = "ready";
